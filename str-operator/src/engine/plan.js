// Pure deterministic weekly plan & Action Draft builder.
// Plain JavaScript in, plain JSON out. Zero DB, SQL, or Node-only dependencies.
import {
  actionDraftId,
  createActionDraft,
  domainAndBotForSignal,
  severityFromSignal,
} from "./actions.js";
import { formatCents, formatDate, formatDollarsCompact, weekDates } from "./dates.js";
import { bumpSeverity, evaluateWindowGuardrails } from "./guardrails.js";
import { instagramDraft } from "./instagram.js";
import {
  calibratedTargetCents,
  computeLearningPriors,
  learnedSignalNote,
} from "./learning.js";
import {
  enforcePricingDraftGuardrails,
  isSuggestedUndercut,
  pricingGuardrails,
} from "./pricingAuth.js";
import { buildDemandActionDrafts, buildDemandSnapshot } from "./demand.js";
import { buildPriceLabsSummary } from "./pricelabs.js";
import { SEVERITY, compareNight } from "./signals.js";
import { buildLodgingTaxSnapshot, buildTaxActionDrafts } from "./tax.js";
import { buildGuestVettingActionDraft } from "./vetting.js";
import { REASONING_PROMPT, callProvider, extractJson, numbersAreAllowed } from "../models/providers.js";

export { compareNight };

function names(rows) {
  return rows.map((row) => row.name).join(", ");
}

function priceLabsNightContext(plNight) {
  if (!plNight) return null;
  const bits = [];
  if (plNight.p50_cents != null) {
    const delta = plNight.delta_vs_p50_label ? ` (${plNight.delta_vs_p50_label})` : "";
    bits.push(`P50 ${formatCents(plNight.p50_cents)}${delta}`);
  }
  if (plNight.median_booked_cents != null) {
    bits.push(`booked median ${formatCents(plNight.median_booked_cents)}`);
  }
  if (plNight.rec_price_cents != null) {
    bits.push(`PL rec ${formatCents(plNight.rec_price_cents)}`);
  }
  if (plNight.occupancy_pct != null) {
    const stly = plNight.stly_occupancy_pct != null ? ` vs ${Math.round(plNight.stly_occupancy_pct)}% STLY` : "";
    bits.push(`${Math.round(plNight.occupancy_pct)}% mkt occ${stly}`);
  }
  return bits.length ? `PriceLabs 3BR comps: ${bits.join(" · ")}.` : null;
}

export function moveFor(
  comparison,
  askingCents,
  priceLabs,
  { plNight = null, calibratedTarget = null } = {},
) {
  const asking = formatCents(askingCents);
  const plDetail = priceLabsNightContext(plNight);
  const slot = plDetail || priceLabs.message;

  if (comparison.signal === "withheld") {
    return {
      what: "Flag a closest match before this date is compared.",
      why: `Rate, availability, and review comparisons stay on the closest matches so a distant property does not set the read.${plDetail ? ` ${plDetail}` : ""}`,
      move: "One move: flag at least one closest match. Nothing is inferred from the rest of the list.",
    };
  }
  if (comparison.signal === "undercutting") {
    const cheaper = comparison.openCheaper
      .map((row) => `${row.name} at ${formatCents(row.reading.rate_cents)}`)
      .join("; ");
    let targetHint;
    if (calibratedTarget != null && askingCents != null && askingCents > calibratedTarget) {
      targetHint = ` Review trimming toward learned clearing target ${formatDollarsCompact(calibratedTarget)} (calibrated vs P50 ${formatCents(plNight.p50_cents)}) in PriceLabs.`;
    } else if (plNight?.p50_cents != null && askingCents != null && askingCents > plNight.p50_cents) {
      targetHint = ` Review trimming toward ${formatCents(plNight.p50_cents)} P50 in PriceLabs.`;
    } else {
      targetHint = " Compare this date in PriceLabs before changing anything.";
    }
    return {
      what: "Review the gap against a lower public rate.",
      why: `Snapshots show ${cheaper}, below your asking rate of ${asking}.${plDetail ? ` ${plDetail}` : ""}`,
      move: `One move:${targetHint} ${plDetail ? "" : `${slot} `}This tool does not change the rate.`,
    };
  }
  if (comparison.signal === "sold_out") {
    let holdHint;
    if (calibratedTarget != null) {
      holdHint = ` Closest comps are sold out; check min-stay / visibility and compare your ${asking} ask against learned clearing target ${formatDollarsCompact(calibratedTarget)}.`;
    } else if (plNight?.p75_cents != null) {
      holdHint = ` Closest comps are sold out; check whether your ${asking} ask fits the ${formatCents(plNight.p50_cents)}–${formatCents(plNight.p75_cents)} P50–P75 band (and check min-stay / listing visibility).`;
    } else {
      holdHint = " Treat the open night as the outlier and review min-stay and rate in PriceLabs.";
    }
    return {
      what: "Your night is open while the closest matches are sold out.",
      why: `Every flagged closest match with a snapshot is sold out (${names(comparison.sold)}).${plDetail ? ` ${plDetail}` : ""}`,
      move: `One move:${holdHint} ${plDetail ? "" : `${slot} `}This tool does not change the rate or the calendar.`,
    };
  }
  if (comparison.signal === "shared_slow_date") {
    const occHint = plNight?.occupancy_pct != null && plNight.occupancy_pct < 40
      ? ` Market occupancy is soft (${Math.round(plNight.occupancy_pct)}%), so use the Instagram draft instead of slashing rate blindly.`
      : " Use the Instagram draft for this date.";
    return {
      what: "The slow date is shared.",
      why: `${comparison.open.length} flagged closest match${comparison.open.length === 1 ? " is" : "es are"} still open and ${comparison.sold.length} ${comparison.sold.length === 1 ? "is" : "are"} sold out. None of the open rates sit below ${asking}.${plDetail ? ` ${plDetail}` : ""}`,
      move: `One move:${occHint} ${plDetail ? "" : `${slot} `}This tool does not post it.`,
    };
  }
  return {
    what: "The snapshot for this date is missing.",
    why: `A flagged closest match has no public reading on this night.${plDetail ? ` ${plDetail}` : ""}`,
    move: `One move: add the public rate and availability you can see, or lean on the PriceLabs benchmark. ${plDetail ? "" : `${slot} `}Nothing is filled in for you.`,
  };
}

function mergeActionLists({ items, guestDraft, taxDrafts = [], demandDrafts = [] }) {
  const actions = [
    ...items.map((item) => item.action_draft),
    ...(guestDraft ? [guestDraft] : []),
    ...taxDrafts,
    ...demandDrafts,
  ];
  return {
    actions,
    approval_queue: actions.filter((draft) => draft.status === "pending"),
  };
}

export function buildDeterministicPlan({
  propertyId = "breckhaus-aframe",
  week = weekDates(),
  nights = [],
  competitors = [],
  events = [],
  priceLabs = null,
  learning = null,
  decisionsByDraftId = {},
  property = null,
  locationProfile = null,
  avalara = null,
  demandFeeds = null,
}) {
  const pl = priceLabs && priceLabs.connected ? priceLabs : buildPriceLabsSummary([]);
  const priors = learning?.priors ?? computeLearningPriors(learning);
  const closest = competitors.filter((row) => row.included && row.closest);
  const slow = nights.filter((night) => night.status === "open");
  const guardrails = evaluateWindowGuardrails({
    nights,
    priceLabsByNight: pl.by_night ?? {},
  });
  const weekStart = week[0] ?? nights[0]?.night ?? null;
  const tax = buildLodgingTaxSnapshot({
    propertyId,
    property,
    profile: locationProfile,
    avalara,
    weekStart,
  });
  const demand = buildDemandSnapshot({
    propertyId,
    property,
    profile: locationProfile,
    week,
    nights,
    events,
    feeds: demandFeeds,
  });
  const taxDrafts = buildTaxActionDrafts({
    tax,
    decisionsByDraftId,
    propertyId,
    weekStart: weekStart || "general",
  });
  const demandDrafts = buildDemandActionDrafts({
    demand,
    decisionsByDraftId,
    propertyId,
    weekStart: weekStart || "general",
  });

  const items = slow.map((night) => {
    const comparison = compareNight({
      night: night.night,
      askingCents: night.asking_cents,
      closest,
    });
    const plNight = pl.by_night?.[night.night] ?? null;
    const signalPrior = priors.signal_priors?.[comparison.signal] ?? null;
    const rankBoost = signalPrior?.rank_boost ?? 0;
    const baseSeverity = SEVERITY[comparison.signal] ?? 0;
    const nightGuard = guardrails.by_night?.[night.night] ?? { breaches: [], severity: "low", summary: null, breach_count: 0 };
    const guardBoost = nightGuard.breach_count
      ? (nightGuard.severity === "high" ? 0.75 : nightGuard.severity === "medium" ? 0.35 : 0.15)
      : 0;
    const effectiveScore = Math.round((baseSeverity + rankBoost + guardBoost) * 100) / 100;
    const calibratedTarget = calibratedTargetCents(plNight, priors);
    const learnedNote = learnedSignalNote(learning, comparison.signal);
    const statement = moveFor(comparison, night.asking_cents, pl, {
      plNight,
      calibratedTarget,
    });
    const ig = instagramDraft({ night: night.night, events });
    const { domain, owner_bot } = domainAndBotForSignal(comparison.signal);
    const draftId = actionDraftId({ propertyId, targetDate: night.night, domain });
    const persisted = decisionsByDraftId[draftId] ?? null;
    const draftSeverity = bumpSeverity(
      severityFromSignal(comparison.signal, rankBoost),
      nightGuard.severity,
    );
    const rationaleParts = [
      statement.why,
      learnedNote,
      nightGuard.summary,
    ].filter(Boolean);

    const comps = comparison.known.map((row) => ({
      id: row.id,
      name: row.name,
      availability: row.reading.availability,
      rate_cents: row.reading.rate_cents,
      rate_label: formatCents(row.reading.rate_cents),
      source: row.reading.source,
      comp_weight: priors.comp_weights?.[row.id] ?? 1.0,
    }));

    const undercut = isSuggestedUndercut(night.asking_cents, plNight?.rec_price_cents ?? null);
    const proposed = undercut
      ? `${statement.move} HARD RULE: PriceLabs rec ${formatDollarsCompact(plNight.rec_price_cents)} is under current ask ${formatDollarsCompact(night.asking_cents)} — Approve/Dismiss only; never auto-update pricing.`
      : statement.move;

    const actionDraft = enforcePricingDraftGuardrails(createActionDraft({
      id: draftId,
      property_id: propertyId,
      domain,
      owner_bot,
      target_date: night.night,
      severity: draftSeverity,
      title: `${formatDate(night.night)}: ${statement.what}`,
      rationale: rationaleParts.join(" "),
      proposed_action: proposed,
      status: persisted?.status ?? "pending",
      decided_by: persisted?.decided_by ?? null,
      decided_at: persisted?.decided_at ?? null,
      outcome: persisted?.outcome ?? null,
      handoff_payload: {
        signal: comparison.signal,
        asking_cents: night.asking_cents,
        calibrated_target_cents: calibratedTarget,
        pricelabs_p50_cents: plNight?.p50_cents ?? null,
        pricelabs_rec_cents: plNight?.rec_price_cents ?? null,
        rank_boost: rankBoost,
        effective_score: effectiveScore,
        guardrails: nightGuard,
        price_undercut: undercut,
        pricing_hard_rules: pricingGuardrails(),
        apply_externally: false,
        instagram: domain === "marketing" ? ig : null,
      },
    }));

    return {
      date: night.night,
      date_label: formatDate(night.night),
      signal: comparison.signal,
      severity: baseSeverity,
      rank_boost: rankBoost,
      guardrail_boost: guardBoost,
      effective_score: effectiveScore,
      asking_cents: night.asking_cents,
      asking_label: night.asking_cents == null ? null : formatCents(night.asking_cents),
      asking_source: night.source,
      calibrated_target_cents: calibratedTarget,
      calibrated_target_label: calibratedTarget == null ? null : formatDollarsCompact(calibratedTarget),
      pricelabs: plNight,
      learned_note: learnedNote,
      guardrails: nightGuard,
      price_undercut: undercut,
      ...statement,
      move: proposed,
      comps,
      instagram: ig,
      action_draft: actionDraft,
    };
  });

  // Self-recursive ordering: base severity adjusted by bounded historical rank_boost.
  items.sort((a, b) => b.effective_score - a.effective_score || a.date.localeCompare(b.date));
  items.forEach((item, index) => {
    item.rank = index + 1;
  });

  const booked = nights.filter((night) => night.status === "booked").length;
  const weekEnd = week[week.length - 1] ?? nights[nights.length - 1]?.night ?? null;
  const guestDraftId = actionDraftId({
    propertyId,
    targetDate: weekStart || "general",
    domain: "guest_draft",
  });
  const guestDraft = buildGuestVettingActionDraft({
    propertyId,
    weekStart: weekStart || "general",
    persisted: decisionsByDraftId[guestDraftId] ?? null,
  });
  const merged = mergeActionLists({ items, guestDraft, taxDrafts, demandDrafts });

  return {
    property_id: propertyId,
    week_start: weekStart,
    week_end: weekEnd,
    provider: "cursor",
    mode: "stub",
    publish_allowed: false,
    price_changes_allowed: false,
    price_labs: pl,
    tax,
    demand,
    priors,
    pace: {
      nights: nights.length,
      booked,
      open: slow.length,
      label: `${booked} booked and ${slow.length} open across ${weekStart ?? "this window"} to ${weekEnd ?? "end"}.`,
    },
    closest: closest.map((row) => ({
      id: row.id,
      name: row.name,
      similarity: row.similarity,
      rating: row.rating,
      review_count: row.review_count,
      signal_source: row.signal_source,
      comp_weight: priors.comp_weights?.[row.id] ?? 1.0,
    })),
    items,
    ...merged,
    pricing_hard_rules: pricingGuardrails(),
    guest_vetting_draft_id: guestDraftId,
    guardrails,
  };
}

export function applyModelMoves(plan, rawModelText, packet) {
  const parsed = extractJson(rawModelText);
  const moves = Array.isArray(parsed?.moves) ? parsed.moves : [];
  const byDate = new Map(moves.map((move) => [move.date, move]));
  const acceptable = plan.items.every((item) => {
    const move = byDate.get(item.date);
    if (!move || move.signal !== item.signal || !move.move) return false;
    return numbersAreAllowed(move.move, packet);
  });
  if (!acceptable || moves.length !== plan.items.length) {
    return { ...plan, mode: "live_rejected" };
  }
  const items = plan.items.map((item) => {
    const rewritten = byDate.get(item.date).move;
    return {
      ...item,
      move: rewritten,
      action_draft: { ...item.action_draft, proposed_action: rewritten },
    };
  });
  const retained = (plan.actions ?? []).filter((draft) => (
    draft.domain === "guest_draft" || draft.domain === "tax" || draft.domain === "demand"
  ));
  const actions = [
    ...items.map((item) => item.action_draft),
    ...retained,
  ];
  return {
    ...plan,
    mode: "live",
    items,
    actions,
    approval_queue: actions.filter((draft) => draft.status === "pending"),
  };
}

export async function buildWeeklyPlan({
  propertyId = "breckhaus-aframe",
  week,
  nights,
  competitors,
  events,
  priceLabs = null,
  learning = null,
  decisionsByDraftId = {},
  property = null,
  locationProfile = null,
  avalara = null,
  demandFeeds = null,
  env,
  fetchImpl,
  allowLive = false,
}) {
  const plan = buildDeterministicPlan({
    propertyId,
    week,
    nights,
    competitors,
    events,
    priceLabs,
    learning,
    decisionsByDraftId,
    property,
    locationProfile,
    avalara,
    demandFeeds,
  });
  const packet = JSON.stringify({
    nights: plan.items.map((item) => ({
      date: item.date,
      signal: item.signal,
      move: item.move,
      asking_label: item.asking_label,
    })),
  });
  const call = await callProvider({
    env,
    provider: "cursor",
    prompt: `${REASONING_PROMPT}\n\nPacket:\n${packet}`,
    fetchImpl,
    allowLive,
  });
  if (call.mode !== "live") return plan;
  return applyModelMoves(plan, call.text, packet);
}
