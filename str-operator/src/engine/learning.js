import { formatCents, formatDate, formatDollarsCompact } from "./dates.js";
import { compareNight } from "./plan.js";

const TRACKED_SIGNALS = ["undercutting", "sold_out", "shared_slow_date"];

function avg(values) {
  const nums = values.filter((value) => value != null && Number.isFinite(value));
  if (!nums.length) return null;
  return nums.reduce((sum, value) => sum + value, 0) / nums.length;
}

function signedDollars(cents) {
  if (cents == null) return null;
  const prefix = cents > 0 ? "+" : (cents < 0 ? "-" : "");
  return `${prefix}${formatDollarsCompact(Math.abs(cents))}`;
}

export function snapshotContextForNight({ night, askingCents, closest, priceLabsByNight }) {
  const comparison = compareNight({ night, askingCents, closest });
  const rates = comparison.known
    .map((row) => row.reading?.rate_cents)
    .filter((value) => value != null && Number.isFinite(value));
  const closestMinCents = rates.length ? Math.min(...rates) : null;
  const pl = priceLabsByNight?.[night] ?? null;
  const compMeta = comparison.known.map((row) => ({
    id: row.id,
    name: row.name,
    availability: row.reading?.availability ?? null,
    rate_cents: row.reading?.rate_cents ?? null,
  }));
  return {
    signal: comparison.signal,
    closest_min_cents: closestMinCents,
    pricelabs_p50_cents: pl?.p50_cents ?? null,
    pricelabs_rec_cents: pl?.rec_price_cents ?? null,
    closest_comp_ids: compMeta,
  };
}

export async function recordHospitableSyncOutcomes({
  store,
  propertyId = "breckhaus-aframe",
  week,
  previousNights = [],
  nextNights = [],
  competitors = [],
  priceLabsByNight = {},
  syncedAt = new Date().toISOString(),
}) {
  const prevByNight = new Map(previousNights.map((row) => [row.night, row]));
  const closest = competitors.filter((row) => row.included && row.closest);
  const transitions = [];

  for (const next of nextNights) {
    const prev = prevByNight.get(next.night);
    if (!prev) continue;
    const askingCents = prev.asking_cents ?? next.asking_cents ?? null;
    const ctx = snapshotContextForNight({
      night: next.night,
      askingCents,
      closest,
      priceLabsByNight,
    });

    let eventType = null;
    let outcome = null;
    if (prev.status === "open" && next.status === "booked") {
      eventType = "booking_conversion";
      outcome = "booked";
    } else if (prev.status === "booked" && next.status === "open") {
      eventType = "cancellation_reopened";
      outcome = "reopened";
    } else if (
      prev.status === "open"
      && next.status === "open"
      && prev.source === "hospitable-calendar"
    ) {
      eventType = "stalled_open";
      outcome = "still_open";
    }

    if (!eventType) continue;

    const note = eventType === "booking_conversion"
      ? `${next.night} converted open → booked${askingCents != null ? ` at ${formatCents(askingCents)}` : ""}.`
      : eventType === "cancellation_reopened"
        ? `${next.night} reopened booked → open.`
        : `${next.night} stayed open across consecutive Hospitable syncs.`;

    await store.run(
      `INSERT INTO learning_events (
         id, property_id, night, event_type, from_status, to_status,
         signal, action, asking_cents, pricelabs_p50_cents, pricelabs_rec_cents,
         closest_min_cents, closest_comp_ids_json, outcome, note, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `learn-${crypto.randomUUID()}`,
        propertyId,
        next.night,
        eventType,
        prev.status,
        next.status,
        ctx.signal,
        askingCents,
        ctx.pricelabs_p50_cents,
        ctx.pricelabs_rec_cents,
        ctx.closest_min_cents,
        JSON.stringify(ctx.closest_comp_ids),
        outcome,
        note,
        syncedAt,
      ],
    );

    transitions.push({
      night: next.night,
      event_type: eventType,
      from_status: prev.status,
      to_status: next.status,
      signal: ctx.signal,
      asking_cents: askingCents,
      pricelabs_p50_cents: ctx.pricelabs_p50_cents,
    });
  }

  const converted = transitions.filter((row) => row.event_type === "booking_conversion").length;
  const reopened = transitions.filter((row) => row.event_type === "cancellation_reopened").length;
  const stalled = transitions.filter((row) => row.event_type === "stalled_open").length;
  const openCount = nextNights.filter((row) => row.status === "open").length;
  const bookedCount = nextNights.filter((row) => row.status === "booked").length;
  const summaryParts = [`${openCount} open`, `${bookedCount} booked`];
  if (converted) summaryParts.push(`${converted} converted`);
  if (reopened) summaryParts.push(`${reopened} reopened`);
  if (stalled) summaryParts.push(`${stalled} still open`);

  await store.run(
    `INSERT INTO sync_events (
       id, property_id, vendor, week_start, week_end, ok, written,
       open_count, booked_count, transitions_json, summary, created_at
     ) VALUES (?, ?, 'hospitable', ?, ?, 1, ?, ?, ?, ?, ?, ?)`,
    [
      `sync-hosp-${crypto.randomUUID()}`,
      propertyId,
      week[0],
      week[week.length - 1],
      nextNights.length,
      openCount,
      bookedCount,
      JSON.stringify(transitions),
      `Hospitable sync: ${summaryParts.join(", ")}.`,
      syncedAt,
    ],
  );

  return {
    transitions,
    converted,
    reopened,
    stalled,
    summary: summaryParts.join(", "),
  };
}

function parseCompMeta(jsonText) {
  if (!jsonText) return [];
  try {
    const parsed = JSON.parse(jsonText);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function computeLearningSummary({
  syncEvents = [],
  learningEvents = [],
  feedbackRows = [],
  workspace = null,
  priceLabs = null,
} = {}) {
  const hospitableSyncs = syncEvents.filter((row) => row.vendor === "hospitable" && row.ok);
  const priceLabsSyncs = syncEvents.filter((row) => row.vendor === "pricelabs" && row.ok);

  const conversions = learningEvents.filter(
    (row) => row.event_type === "booking_conversion" || row.outcome === "booked",
  );
  const stalled = learningEvents.filter(
    (row) => row.event_type === "stalled_open" || row.outcome === "still_open",
  );
  const reopened = learningEvents.filter(
    (row) => row.event_type === "cancellation_reopened" || row.outcome === "reopened",
  );
  const ownerActions = learningEvents.filter((row) => row.event_type === "owner_feedback");

  const resolvedTotal = conversions.length + stalled.length;
  const conversionRatePct = resolvedTotal > 0
    ? Math.round((conversions.length / resolvedTotal) * 100)
    : null;

  const bySignal = {};
  for (const signal of TRACKED_SIGNALS) {
    const sigBooked = conversions.filter((row) => row.signal === signal);
    const sigStalled = stalled.filter((row) => row.signal === signal);
    const sigReopened = reopened.filter((row) => row.signal === signal);
    const sigTotal = sigBooked.length + sigStalled.length;
    const bookedDeltas = sigBooked
      .filter((row) => row.asking_cents != null && row.pricelabs_p50_cents != null)
      .map((row) => row.asking_cents - row.pricelabs_p50_cents);
    const stalledDeltas = sigStalled
      .filter((row) => row.asking_cents != null && row.pricelabs_p50_cents != null)
      .map((row) => row.asking_cents - row.pricelabs_p50_cents);
    const bookedAsks = sigBooked
      .map((row) => row.asking_cents)
      .filter((value) => value != null);

    bySignal[signal] = {
      booked: sigBooked.length,
      still_open: sigStalled.length,
      reopened: sigReopened.length,
      total_outcomes: sigTotal,
      hit_rate_pct: sigTotal > 0 ? Math.round((sigBooked.length / sigTotal) * 100) : null,
      avg_booked_ask_cents: bookedAsks.length ? Math.round(avg(bookedAsks)) : null,
      avg_booked_vs_p50_cents: bookedDeltas.length ? Math.round(avg(bookedDeltas)) : null,
      avg_stalled_vs_p50_cents: stalledDeltas.length ? Math.round(avg(stalledDeltas)) : null,
    };
  }

  // Pricing calibration across all observed booked vs stalled nights
  const allBookedAsks = conversions.map((row) => row.asking_cents).filter((value) => value != null);
  const allBookedVsP50 = conversions
    .filter((row) => row.asking_cents != null && row.pricelabs_p50_cents != null)
    .map((row) => row.asking_cents - row.pricelabs_p50_cents);
  const allStalledVsP50 = stalled
    .filter((row) => row.asking_cents != null && row.pricelabs_p50_cents != null)
    .map((row) => row.asking_cents - row.pricelabs_p50_cents);

  const avgBookedAsk = allBookedAsks.length ? Math.round(avg(allBookedAsks)) : null;
  const avgBookedVsP50 = allBookedVsP50.length ? Math.round(avg(allBookedVsP50)) : null;
  const avgStalledVsP50 = allStalledVsP50.length ? Math.round(avg(allStalledVsP50)) : null;

  let targetP50OffsetCents = null;
  if (avgBookedVsP50 != null && avgStalledVsP50 != null && avgStalledVsP50 > avgBookedVsP50) {
    targetP50OffsetCents = Math.round((avgBookedVsP50 + avgStalledVsP50) / 2);
  } else if (avgBookedVsP50 != null) {
    targetP50OffsetCents = avgBookedVsP50;
  }

  let calibrationSummary;
  if (avgBookedVsP50 != null && avgStalledVsP50 != null) {
    if (avgStalledVsP50 > avgBookedVsP50) {
      calibrationSummary = `Booked nights cleared at avg ${formatDollarsCompact(avgBookedAsk)} (${signedDollars(avgBookedVsP50)} vs P50, n=${allBookedVsP50.length}); stalled open nights sit higher at ${signedDollars(avgStalledVsP50)} vs P50 (n=${allStalledVsP50.length}). Target ceiling: P50 ${signedDollars(targetP50OffsetCents)}.`;
    } else {
      calibrationSummary = `Booked nights cleared at avg ${formatDollarsCompact(avgBookedAsk)} (${signedDollars(avgBookedVsP50)} vs P50, n=${allBookedVsP50.length}) while stalled nights sat at ${signedDollars(avgStalledVsP50)} vs P50 (n=${allStalledVsP50.length}) — demand or min-stay gap rather than rate alone; hold near P50 ${signedDollars(avgBookedVsP50)} and check min-stay / promo.`;
    }
  } else if (avgBookedVsP50 != null) {
    calibrationSummary = `Booked nights cleared at avg ${formatDollarsCompact(avgBookedAsk)} (${signedDollars(avgBookedVsP50)} vs P50, n=${allBookedVsP50.length}). Keep open asks near P50 ${signedDollars(avgBookedVsP50)} until stalled nights accumulate.`;
  } else if (avgBookedAsk != null) {
    calibrationSummary = `${conversions.length} booked transition${conversions.length === 1 ? "" : "s"} cleared at avg ${formatDollarsCompact(avgBookedAsk)}. Sync PriceLabs to measure exact P50 clearing spread.`;
  } else if (avgStalledVsP50 != null) {
    calibrationSummary = `${allStalledVsP50.length} stalled open night${allStalledVsP50.length === 1 ? "" : "s"} averaged ${signedDollars(avgStalledVsP50)} vs P50 with 0 conversions yet — test trimming asks closer to P50.`;
  } else {
    calibrationSummary = "No booked vs. stalled price spread recorded yet. Sync Hospitable across 2 pulls or log a move outcome to calibrate your clearing band vs. PriceLabs P50.";
  }

  // Comp curation intelligence: track which closest comps actually predict Breckhaus outcomes + concrete gaps
  const compTracker = new Map();
  for (const event of [...conversions, ...stalled]) {
    const isBooked = event.event_type === "booking_conversion" || event.outcome === "booked";
    for (const comp of parseCompMeta(event.closest_comp_ids_json)) {
      if (!comp?.id) continue;
      const entry = compTracker.get(comp.id) ?? {
        id: comp.id,
        name: comp.name || comp.id,
        aligned: 0,
        observed: 0,
      };
      entry.observed += 1;
      // Predictive alignment: comp sold_out when we booked, OR comp open cheaper when we stalled.
      const soldOutMatchedBook = isBooked && comp.availability === "sold_out";
      const undercutMatchedStall = !isBooked
        && comp.availability === "open"
        && comp.rate_cents != null
        && event.asking_cents != null
        && comp.rate_cents < event.asking_cents;
      const openMatchedStall = !isBooked && comp.availability === "open";
      if (soldOutMatchedBook || undercutMatchedStall || openMatchedStall) {
        entry.aligned += 1;
      }
      compTracker.set(comp.id, entry);
    }
  }

  const curationInsights = [];
  const compAccuracy = [...compTracker.values()]
    .map((entry) => ({
      ...entry,
      alignment_pct: entry.observed > 0 ? Math.round((entry.aligned / entry.observed) * 100) : null,
    }))
    .sort((a, b) => (b.alignment_pct ?? 0) - (a.alignment_pct ?? 0) || b.observed - a.observed);

  for (const comp of compAccuracy.slice(0, 2)) {
    curationInsights.push({
      kind: "comp_accuracy",
      competitor_id: comp.id,
      title: `${comp.name}: ${comp.aligned}/${comp.observed} (${comp.alignment_pct}%) outcome alignment`,
      detail: comp.alignment_pct >= 60
        ? `Keep ${comp.name} flagged as a closest match — its availability/rate tracked Breckhaus outcomes.`
        : `${comp.name} diverged on ${comp.observed - comp.aligned}/${comp.observed} outcomes — verify its nightly rates or reconsider closest-match flag.`,
    });
  }

  if (workspace?.competitors) {
    const samples = workspace.competitors.filter((row) => row.signal_source !== "owner-entered");
    if (samples.length > 0) {
      curationInsights.push({
        kind: "sample_cleanup",
        title: `${samples.length} sample competitor${samples.length === 1 ? "" : "s"} still in set`,
        detail: `Replace sample fixtures with 5–10 real Breckenridge comps so signal tracking learns from live listings.`,
      });
    }
    const closest = workspace.competitors.filter((row) => row.included && row.closest);
    const openNights = (workspace.nights ?? []).filter((row) => row.status === "open");
    const uncoveredOpen = openNights.filter((night) => !closest.some(
      (comp) => (comp.nights ?? []).some((cn) => cn.night === night.night),
    ));
    if (uncoveredOpen.length > 0 && closest.length > 0) {
      curationInsights.push({
        kind: "coverage_gap",
        title: `${uncoveredOpen.length} open night${uncoveredOpen.length === 1 ? "" : "s"} missing closest-comp rates`,
        detail: `Add comp readings for ${uncoveredOpen.map((n) => formatDate(n.night)).join(", ")} on /competitors.`,
      });
    }
  }

  if (priceLabs?.connected && priceLabs.week_avg) {
    if (priceLabs.week_avg.open_above_p75 > 0) {
      curationInsights.push({
        kind: "pricelabs_outlier",
        title: `${priceLabs.week_avg.open_above_p75} open night${priceLabs.week_avg.open_above_p75 === 1 ? "" : "s"} priced above market P75`,
        detail: `Check whether those open nights carry event/holiday demand (${Math.round(priceLabs.week_avg.occupancy_pct ?? 0)}% avg market occ) or should move closer to P50–P75.`,
      });
    }
  }

  const recentEvents = learningEvents.slice(0, 6).map((row) => {
    const deltaP50 = row.asking_cents != null && row.pricelabs_p50_cents != null
      ? row.asking_cents - row.pricelabs_p50_cents
      : null;
    return {
      id: row.id,
      night: row.night,
      date_label: /^\d{4}-\d{2}-\d{2}$/.test(row.night) ? formatDate(row.night) : row.night,
      event_type: row.event_type,
      from_status: row.from_status,
      to_status: row.to_status,
      signal: row.signal,
      action: row.action,
      outcome: row.outcome,
      asking_cents: row.asking_cents,
      asking_label: row.asking_cents == null ? null : formatCents(row.asking_cents),
      delta_vs_p50_label: signedDollars(deltaP50),
      note: row.note,
      created_at: row.created_at,
    };
  });

  const totalEvidence = learningEvents.length;
  let maturity = "cold";
  if (conversions.length >= 2 || totalEvidence >= 5) maturity = "active";
  else if (hospitableSyncs.length >= 1 || totalEvidence >= 1) maturity = "warming";

  return {
    built: true,
    maturity,
    counts: {
      hospitable_syncs: hospitableSyncs.length,
      pricelabs_syncs: priceLabsSyncs.length,
      total_events: totalEvidence,
      conversions: conversions.length,
      stalled_open: stalled.length,
      reopened: reopened.length,
      owner_actions: ownerActions.length,
      notes: feedbackRows.length,
    },
    conversion_rate_pct: conversionRatePct,
    last_hospitable_sync: hospitableSyncs[0]?.created_at ?? null,
    last_pricelabs_sync: priceLabsSyncs[0]?.created_at ?? null,
    by_signal: bySignal,
    pricing_calibration: {
      booked_sample_size: conversions.length,
      stalled_sample_size: stalled.length,
      avg_booked_ask_cents: avgBookedAsk,
      avg_booked_vs_p50_cents: avgBookedVsP50,
      avg_booked_vs_p50_label: signedDollars(avgBookedVsP50),
      avg_stalled_vs_p50_cents: avgStalledVsP50,
      avg_stalled_vs_p50_label: signedDollars(avgStalledVsP50),
      target_p50_offset_cents: targetP50OffsetCents,
      target_p50_offset_label: signedDollars(targetP50OffsetCents),
      summary: calibrationSummary,
    },
    comp_accuracy: compAccuracy,
    curation_insights: curationInsights,
    recent_events: recentEvents,
  };
}

export function learnedSignalNote(learning, signal) {
  if (!learning) return null;
  const stats = learning.by_signal?.[signal];
  if (stats && stats.total_outcomes > 0) {
    const spread = stats.avg_booked_vs_p50_cents != null
      ? ` (booked avg ${signedDollars(stats.avg_booked_vs_p50_cents)} vs P50)`
      : (stats.avg_booked_ask_cents != null ? ` (booked avg ${formatCents(stats.avg_booked_ask_cents)})` : "");
    return `Learned (${signal.replaceAll("_", " ")}): ${stats.booked}/${stats.total_outcomes} converted (${stats.hit_rate_pct}%)${spread}.`;
  }
  if (learning.pricing_calibration?.target_p50_offset_label) {
    return `Learned clearing band: avg ${learning.pricing_calibration.target_p50_offset_label} vs PriceLabs P50 (n=${learning.pricing_calibration.booked_sample_size}).`;
  }
  return null;
}

export async function loadLearningState(store, { workspace = null, priceLabs = null } = {}) {
  const syncEvents = await store.all(
    "SELECT * FROM sync_events WHERE property_id = ? ORDER BY created_at DESC LIMIT 60",
    ["breckhaus-aframe"],
  );
  const learningEvents = await store.all(
    "SELECT * FROM learning_events WHERE property_id = ? ORDER BY created_at DESC LIMIT 200",
    ["breckhaus-aframe"],
  );
  const feedbackRows = await store.all(
    "SELECT * FROM feedback_log WHERE property_id = ? ORDER BY created_at DESC LIMIT 100",
    ["breckhaus-aframe"],
  );
  return computeLearningSummary({ syncEvents, learningEvents, feedbackRows, workspace, priceLabs });
}
