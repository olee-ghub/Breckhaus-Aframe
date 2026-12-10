// Pure pricing guardrails for Phase 1 Action Drafts (portable into breckhaus-dash).
// Plain JSON in/out. Zero DB, HTTP, or Node dependencies.
import { formatDollarsCompact, weekday } from "./dates.js";

export const GUARDRAIL_RULES = [
  "floor_band",
  "ceiling_band",
  "unusual_change",
  "weekend_gap",
  "pricelabs_undercut",
];

const RULE_SET = new Set(GUARDRAIL_RULES);

export function isWeekendNight(iso) {
  const day = weekday(iso);
  return day === 5 || day === 6; // Friday or Saturday UTC calendar date
}

function severityRank(severity) {
  if (severity === "high") return 3;
  if (severity === "medium") return 2;
  return 1;
}

export function maxSeverity(severities = []) {
  return ["high", "medium", "low"].find((level) => severities.includes(level)) || "low";
}

/**
 * Evaluate Phase 1 pricing guardrails for one open night.
 * @returns {{ breaches: Array, severity: string, summary: string|null }}
 */
export function evaluateNightGuardrails({
  night,
  askingCents = null,
  plNight = null,
  previousOpenAskCents = null,
  nights = [],
} = {}) {
  const breaches = [];

  if (askingCents != null && plNight?.p25_cents != null && askingCents < plNight.p25_cents) {
    breaches.push({
      rule: "floor_band",
      severity: "high",
      detail: `Ask ${formatDollarsCompact(askingCents)} sits below PriceLabs P25 ${formatDollarsCompact(plNight.p25_cents)}.`,
      recommended_cents: plNight.p25_cents,
    });
  }

  if (askingCents != null && plNight?.p90_cents != null && askingCents > plNight.p90_cents) {
    breaches.push({
      rule: "ceiling_band",
      severity: "high",
      detail: `Ask ${formatDollarsCompact(askingCents)} sits above PriceLabs P90 ${formatDollarsCompact(plNight.p90_cents)}.`,
      recommended_cents: plNight.p90_cents,
    });
  }

  // Hard rule: PriceLabs recommendations under the owner's current ask never auto-apply.
  if (
    askingCents != null
    && plNight?.rec_price_cents != null
    && plNight.rec_price_cents < askingCents
  ) {
    breaches.push({
      rule: "pricelabs_undercut",
      severity: "high",
      detail: `PriceLabs suggests ${formatDollarsCompact(plNight.rec_price_cents)}, under the owner's current ask ${formatDollarsCompact(askingCents)}. Queue for Approve/Dismiss — do not update pricing automatically.`,
      recommended_cents: plNight.rec_price_cents,
      auto_apply: false,
      human_authorization_required: true,
    });
  }

  if (
    askingCents != null
    && previousOpenAskCents != null
    && previousOpenAskCents > 0
  ) {
    const delta = askingCents - previousOpenAskCents;
    const pct = Math.abs(delta) / previousOpenAskCents;
    if (pct >= 0.25) {
      breaches.push({
        rule: "unusual_change",
        severity: pct >= 0.4 ? "high" : "medium",
        detail: `Ask moved ${delta >= 0 ? "+" : "-"}${formatDollarsCompact(Math.abs(delta))} (${Math.round(pct * 100)}%) vs prior open night ${formatDollarsCompact(previousOpenAskCents)}.`,
        recommended_cents: previousOpenAskCents,
      });
    }
  }

  if (isWeekendNight(night) && Array.isArray(nights) && nights.length) {
    const byDate = new Map(nights.map((row) => [row.night, row]));
    const neighbors = [];
    // Look one day before and after for weekday neighbors on the same week window.
    for (const offset of [-2, -1, 1, 2]) {
      const [y, m, d] = String(night).split("-").map(Number);
      const stamp = new Date(Date.UTC(y, m - 1, d + offset));
      const iso = stamp.toISOString().slice(0, 10);
      const row = byDate.get(iso);
      if (!row) continue;
      if (isWeekendNight(iso)) continue;
      neighbors.push(row);
    }
    const bookedWeekdays = neighbors.filter((row) => row.status === "booked");
    const openWeekdayAsks = neighbors
      .filter((row) => row.status === "open" && row.asking_cents != null)
      .map((row) => row.asking_cents);
    if (bookedWeekdays.length >= 1) {
      breaches.push({
        rule: "weekend_gap",
        severity: "medium",
        detail: `Weekend night is still open while ${bookedWeekdays.length} nearby weekday${bookedWeekdays.length === 1 ? " is" : "s are"} booked.`,
        recommended_cents: plNight?.p50_cents ?? askingCents,
      });
    } else if (
      askingCents != null
      && openWeekdayAsks.length
    ) {
      const weekdayAvg = Math.round(
        openWeekdayAsks.reduce((sum, value) => sum + value, 0) / openWeekdayAsks.length,
      );
      if (askingCents < Math.round(weekdayAvg * 0.85)) {
        breaches.push({
          rule: "weekend_gap",
          severity: "low",
          detail: `Weekend ask ${formatDollarsCompact(askingCents)} is more than 15% below nearby weekday open asks (avg ${formatDollarsCompact(weekdayAvg)}).`,
          recommended_cents: weekdayAvg,
        });
      }
    }
  }

  const severity = maxSeverity(breaches.map((row) => row.severity));
  const summary = breaches.length
    ? breaches.map((row) => `${row.rule}: ${row.detail}`).join(" ")
    : null;

  return {
    breaches: breaches.filter((row) => RULE_SET.has(row.rule)),
    severity,
    summary,
    breach_count: breaches.length,
  };
}

/**
 * Raise an Action Draft severity when guardrail breaches are stricter.
 */
export function bumpSeverity(baseSeverity, guardrailSeverity) {
  return severityRank(guardrailSeverity) > severityRank(baseSeverity)
    ? guardrailSeverity
    : baseSeverity;
}

/**
 * Evaluate every open night in a window. Pure helper for plan builders.
 */
export function evaluateWindowGuardrails({
  nights = [],
  priceLabsByNight = {},
} = {}) {
  const open = nights
    .filter((row) => row.status === "open")
    .slice()
    .sort((a, b) => a.night.localeCompare(b.night));

  let previousOpenAskCents = null;
  const byNight = {};
  for (const row of open) {
    const result = evaluateNightGuardrails({
      night: row.night,
      askingCents: row.asking_cents ?? null,
      plNight: priceLabsByNight[row.night] ?? null,
      previousOpenAskCents,
      nights,
    });
    byNight[row.night] = result;
    if (row.asking_cents != null) previousOpenAskCents = row.asking_cents;
  }
  return {
    by_night: byNight,
    flagged_nights: Object.entries(byNight)
      .filter(([, value]) => value.breach_count > 0)
      .map(([night]) => night),
  };
}
