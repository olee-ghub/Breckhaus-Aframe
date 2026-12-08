import { formatCents, formatDate } from "./dates.js";
import { instagramDraft } from "./instagram.js";
import { learnedSignalNote } from "./learning.js";
import { REASONING_PROMPT, callProvider, extractJson, numbersAreAllowed } from "../models/providers.js";
import { priceLabsComps } from "../connectors/slots.js";

const SEVERITY = {
  undercutting: 3,
  sold_out: 2,
  shared_slow_date: 1,
  unknown: 0,
  withheld: 0,
};

function readingFor(competitor, night) {
  return (competitor.nights ?? []).find((row) => row.night === night) ?? null;
}

export function compareNight({ night, askingCents, closest }) {
  if (!closest.length) {
    return { signal: "withheld", known: [], missing: [], openCheaper: [], sold: [], open: [] };
  }
  const rows = closest.map((competitor) => ({
    id: competitor.id,
    name: competitor.name,
    reading: readingFor(competitor, night),
  }));
  const known = rows.filter((row) => row.reading);
  const missing = rows.filter((row) => !row.reading);
  const openCheaper = known.filter((row) => {
    const rate = row.reading.rate_cents;
    return row.reading.availability === "open" && rate != null && askingCents != null && rate < askingCents;
  });
  const sold = known.filter((row) => row.reading.availability === "sold_out");
  const open = known.filter((row) => row.reading.availability === "open");
  let signal = "unknown";
  if (openCheaper.length) signal = "undercutting";
  else if (known.length && sold.length === known.length) signal = "sold_out";
  else if (open.length) signal = "shared_slow_date";
  return { signal, known, missing, openCheaper, sold, open };
}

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

export function moveFor(comparison, askingCents, priceLabs, { plNight = null } = {}) {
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
    const targetHint = plNight?.p50_cents != null && askingCents != null && askingCents > plNight.p50_cents
      ? ` Review trimming toward ${formatCents(plNight.p50_cents)} P50 in PriceLabs.`
      : " Compare this date in PriceLabs before changing anything.";
    return {
      what: "Review the gap against a lower public rate.",
      why: `Snapshots show ${cheaper}, below your asking rate of ${asking}.${plDetail ? ` ${plDetail}` : ""}`,
      move: `One move:${targetHint} ${plDetail ? "" : `${slot} `}This tool does not change the rate.`,
    };
  }
  if (comparison.signal === "sold_out") {
    const holdHint = plNight?.p75_cents != null
      ? ` Closest comps are sold out; check whether your ${asking} ask fits the ${formatCents(plNight.p50_cents)}–${formatCents(plNight.p75_cents)} P50–P75 band (and check min-stay / listing visibility).`
      : " Treat the open night as the outlier and review min-stay and rate in PriceLabs.";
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

export function buildDeterministicPlan({ week, nights, competitors, events, priceLabs = null, learning = null }) {
  const pl = priceLabsComps(priceLabs);
  const closest = competitors.filter((row) => row.included && row.closest);
  const slow = nights.filter((night) => night.status === "open");
  const items = slow.map((night) => {
    const comparison = compareNight({
      night: night.night,
      askingCents: night.asking_cents,
      closest,
    });
    const plNight = pl.by_night?.[night.night] ?? null;
    const learnedNote = learnedSignalNote(learning, comparison.signal);
    const statement = moveFor(comparison, night.asking_cents, pl, { plNight, learnedNote });
    return {
      date: night.night,
      date_label: formatDate(night.night),
      signal: comparison.signal,
      severity: SEVERITY[comparison.signal] ?? 0,
      asking_cents: night.asking_cents,
      asking_label: night.asking_cents == null ? null : formatCents(night.asking_cents),
      asking_source: night.source,
      pricelabs: plNight,
      learned_note: learnedNote,
      ...statement,
      comps: comparison.known.map((row) => ({
        name: row.name,
        availability: row.reading.availability,
        rate_label: formatCents(row.reading.rate_cents),
        source: row.reading.source,
      })),
      instagram: instagramDraft({ night: night.night, events }),
    };
  });
  items.sort((a, b) => b.severity - a.severity || a.date.localeCompare(b.date));
  items.forEach((item, index) => {
    item.rank = index + 1;
  });
  const booked = nights.filter((night) => night.status === "booked").length;
  return {
    week_start: week[0],
    week_end: week[week.length - 1],
    provider: "cursor",
    mode: "stub",
    publish_allowed: false,
    price_changes_allowed: false,
    price_labs: pl,
    pace: {
      nights: nights.length,
      booked,
      open: slow.length,
      label: `${booked} booked and ${slow.length} open in the sample week.`,
    },
    closest: closest.map((row) => ({
      id: row.id,
      name: row.name,
      similarity: row.similarity,
      rating: row.rating,
      review_count: row.review_count,
      signal_source: row.signal_source,
    })),
    items,
  };
}

export async function buildWeeklyPlan({
  week,
  nights,
  competitors,
  events,
  priceLabs = null,
  learning = null,
  env,
  fetchImpl,
  allowLive = false,
}) {
  const plan = buildDeterministicPlan({ week, nights, competitors, events, priceLabs, learning });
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
  const parsed = extractJson(call.text);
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
  return {
    ...plan,
    mode: "live",
    items: plan.items.map((item) => ({ ...item, move: byDate.get(item.date).move })),
  };
}
