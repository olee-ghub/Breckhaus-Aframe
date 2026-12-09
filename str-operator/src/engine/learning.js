// Pure deterministic self-recursive learning engine.
// Plain JavaScript in, plain JSON out. Zero DB, HTTP, or Node dependencies.
import { formatDate, formatDollarsCompact } from "./dates.js";
import { snapshotContextForNight } from "./signals.js";

export const TRACKED_SIGNALS = ["undercutting", "sold_out", "shared_slow_date"];

function avg(values) {
  const nums = values.filter((value) => value != null && Number.isFinite(value));
  if (!nums.length) return null;
  return nums.reduce((sum, value) => sum + value, 0) / nums.length;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function signedDollars(cents) {
  if (cents == null) return null;
  const prefix = cents > 0 ? "+" : (cents < 0 ? "-" : "");
  return `${prefix}${formatDollarsCompact(Math.abs(cents))}`;
}

function parseCompMeta(jsonText) {
  if (!jsonText) return [];
  if (Array.isArray(jsonText)) return jsonText;
  try {
    const parsed = JSON.parse(jsonText);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// Pure diff of prior vs incoming Hospitable nights into learning_events & sync_event payload.
export function diffNightsForLearning({
  propertyId = "breckhaus-aframe",
  week = [],
  previousNights = [],
  nextNights = [],
  competitors = [],
  priceLabsByNight = {},
  priorDecisionsByNight = {},
  syncedAt = new Date().toISOString(),
  idFactory = () => `learn-${Math.random().toString(36).slice(2, 10)}`,
}) {
  const prevByNight = new Map(previousNights.map((row) => [row.night, row]));
  const closest = competitors.filter((row) => row.included && row.closest);
  const events = [];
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

    // Link outcome back to any decided Action Draft on this night so the loop learns recursively.
    const priorDecision = priorDecisionsByNight[next.night] ?? null;

    const note = eventType === "booking_conversion"
      ? `${next.night} converted open → booked${askingCents != null ? ` at ${formatDollarsCompact(askingCents)}` : ""}.`
      : eventType === "cancellation_reopened"
        ? `${next.night} reopened booked → open.`
        : `${next.night} stayed open across consecutive Hospitable syncs.`;

    events.push({
      id: idFactory(),
      property_id: propertyId,
      night: next.night,
      event_type: eventType,
      action_draft_id: priorDecision?.action_draft_id ?? null,
      domain: priorDecision?.domain ?? "pricing",
      owner_bot: priorDecision?.owner_bot ?? "revenue_pulse",
      status: priorDecision?.status ?? null,
      decided_by: priorDecision?.decided_by ?? null,
      from_status: prev.status,
      to_status: next.status,
      signal: ctx.signal,
      action: priorDecision?.action ?? null,
      asking_cents: askingCents,
      pricelabs_p50_cents: ctx.pricelabs_p50_cents,
      pricelabs_rec_cents: ctx.pricelabs_rec_cents,
      closest_min_cents: ctx.closest_min_cents,
      closest_comp_ids_json: JSON.stringify(ctx.closest_comp_ids),
      handoff_json: priorDecision?.handoff_json ?? null,
      outcome,
      note,
      created_at: syncedAt,
    });

    transitions.push({
      night: next.night,
      event_type: eventType,
      from_status: prev.status,
      to_status: next.status,
      signal: ctx.signal,
      asking_cents: askingCents,
      pricelabs_p50_cents: ctx.pricelabs_p50_cents,
      linked_action_draft_id: priorDecision?.action_draft_id ?? null,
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

  const syncEvent = {
    id: idFactory(),
    property_id: propertyId,
    vendor: "hospitable",
    week_start: week[0] ?? nextNights[0]?.night ?? "",
    week_end: week[week.length - 1] ?? nextNights[nextNights.length - 1]?.night ?? "",
    ok: 1,
    written: nextNights.length,
    open_count: openCount,
    booked_count: bookedCount,
    transitions_json: JSON.stringify(transitions),
    summary: `Hospitable sync: ${summaryParts.join(", ")}.`,
    created_at: syncedAt,
  };

  return {
    events,
    sync_event: syncEvent,
    transitions,
    converted,
    reopened,
    stalled,
    summary: summaryParts.join(", "),
  };
}

// Compute bounded self-recursive priors from historical outcomes & decided Action Drafts.
export function computeLearningPriors(learning = null) {
  const signalPriors = {};
  for (const signal of TRACKED_SIGNALS) {
    const stats = learning?.by_signal?.[signal];
    const total = stats?.total_outcomes ?? 0;
    const hitRate = stats?.hit_rate_pct ?? null;
    const decided = (stats?.approved ?? 0) + (stats?.dismissed ?? 0);
    const approvalRate = decided > 0 ? Math.round(((stats?.approved ?? 0) / decided) * 100) : null;

    let rankBoost = 0;
    // Boost urgent signals that are stalling and the owner acts on; dampen signals the owner repeatedly dismisses.
    if (total >= 2 && hitRate != null) {
      if (hitRate < 50) rankBoost += 0.4;
      else if (hitRate >= 80) rankBoost -= 0.2;
    }
    if (decided >= 2 && approvalRate != null) {
      if (approvalRate >= 67) rankBoost += 0.35;
      else if (approvalRate <= 33) rankBoost -= 0.45;
    }
    // Extra lift if approved moves converted at a higher rate than unacted/dismissed outcomes.
    if ((stats?.approved_booked ?? 0) > 0 && (stats?.approved_total ?? 0) > 0) {
      const approvedConv = stats.approved_booked / stats.approved_total;
      if (approvedConv >= 0.5) rankBoost += 0.25;
    }

    signalPriors[signal] = {
      rank_boost: Math.round(clamp(rankBoost, -0.6, 1.0) * 100) / 100,
      hit_rate_pct: hitRate,
      approval_rate_pct: approvalRate,
      approved_booked: stats?.approved_booked ?? 0,
      approved_total: stats?.approved_total ?? 0,
      sample_size: total,
    };
  }

  const cal = learning?.pricing_calibration ?? {};
  const calibratedOffsetCents = cal.target_p50_offset_cents ?? null;

  const compWeights = {};
  for (const comp of learning?.comp_accuracy ?? []) {
    if (comp.observed < 2 || comp.alignment_pct == null) {
      compWeights[comp.id] = 1.0;
    } else if (comp.alignment_pct >= 75) {
      compWeights[comp.id] = 1.15;
    } else if (comp.alignment_pct < 50) {
      compWeights[comp.id] = 0.85;
    } else {
      compWeights[comp.id] = 1.0;
    }
  }

  return {
    generation: learning?.counts?.total_events ?? 0,
    decided_count: learning?.counts?.decided_drafts ?? 0,
    signal_priors: signalPriors,
    calibrated_p50_offset_cents: calibratedOffsetCents,
    calibrated_p50_offset_label: signedDollars(calibratedOffsetCents),
    comp_weights: compWeights,
  };
}

// Compute a safe, bounded learned target price for a night from PriceLabs percentiles + recursive offset.
export function calibratedTargetCents(plNight, priors) {
  if (!plNight || plNight.p50_cents == null) return null;
  const offset = priors?.calibrated_p50_offset_cents;
  if (offset == null) return null;
  const raw = plNight.p50_cents + offset;
  const floor = plNight.p25_cents != null ? plNight.p25_cents : Math.round(plNight.p50_cents * 0.75);
  const ceiling = plNight.p90_cents != null ? plNight.p90_cents : Math.round(plNight.p50_cents * 1.45);
  return Math.round(clamp(raw, floor, ceiling));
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
  const ownerActions = learningEvents.filter(
    (row) => row.event_type === "owner_feedback" || row.event_type === "action_decision",
  );
  const decidedDrafts = learningEvents.filter(
    (row) => row.status === "approved" || row.status === "dismissed" || row.status === "handoff_written",
  );
  const approvedDrafts = decidedDrafts.filter(
    (row) => row.status === "approved" || row.status === "handoff_written",
  );
  const dismissedDrafts = decidedDrafts.filter((row) => row.status === "dismissed");

  const resolvedTotal = conversions.length + stalled.length;
  const conversionRatePct = resolvedTotal > 0
    ? Math.round((conversions.length / resolvedTotal) * 100)
    : null;

  const bySignal = {};
  for (const signal of TRACKED_SIGNALS) {
    const sigBooked = conversions.filter((row) => row.signal === signal);
    const sigStalled = stalled.filter((row) => row.signal === signal);
    const sigReopened = reopened.filter((row) => row.signal === signal);
    const sigApproved = approvedDrafts.filter((row) => row.signal === signal);
    const sigDismissed = dismissedDrafts.filter((row) => row.signal === signal);
    const sigApprovedBooked = sigBooked.filter(
      (row) => row.status === "approved" || row.status === "handoff_written",
    );
    const sigApprovedStalled = sigStalled.filter(
      (row) => row.status === "approved" || row.status === "handoff_written",
    );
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
      approved: sigApproved.length,
      dismissed: sigDismissed.length,
      approved_booked: sigApprovedBooked.length,
      approved_total: sigApprovedBooked.length + sigApprovedStalled.length,
      total_outcomes: sigTotal,
      hit_rate_pct: sigTotal > 0 ? Math.round((sigBooked.length / sigTotal) * 100) : null,
      avg_booked_ask_cents: bookedAsks.length ? Math.round(avg(bookedAsks)) : null,
      avg_booked_vs_p50_cents: bookedDeltas.length ? Math.round(avg(bookedDeltas)) : null,
      avg_stalled_vs_p50_cents: stalledDeltas.length ? Math.round(avg(stalledDeltas)) : null,
    };
  }

  // Weight booked outcomes from approved Action Drafts 1.5x so acted-on pricing moves calibrate faster.
  const allBookedAsks = conversions.map((row) => row.asking_cents).filter((value) => value != null);
  const weightedBookedVsP50 = [];
  for (const row of conversions) {
    if (row.asking_cents == null || row.pricelabs_p50_cents == null) continue;
    const delta = row.asking_cents - row.pricelabs_p50_cents;
    weightedBookedVsP50.push(delta);
    if (row.status === "approved" || row.status === "handoff_written") {
      weightedBookedVsP50.push(delta);
    }
  }
  const allBookedVsP50 = conversions
    .filter((row) => row.asking_cents != null && row.pricelabs_p50_cents != null)
    .map((row) => row.asking_cents - row.pricelabs_p50_cents);
  const allStalledVsP50 = stalled
    .filter((row) => row.asking_cents != null && row.pricelabs_p50_cents != null)
    .map((row) => row.asking_cents - row.pricelabs_p50_cents);

  const avgBookedAsk = allBookedAsks.length ? Math.round(avg(allBookedAsks)) : null;
  const avgBookedVsP50 = allBookedVsP50.length ? Math.round(avg(allBookedVsP50)) : null;
  const weightedBookedOffset = weightedBookedVsP50.length ? Math.round(avg(weightedBookedVsP50)) : null;
  const avgStalledVsP50 = allStalledVsP50.length ? Math.round(avg(allStalledVsP50)) : null;

  let targetP50OffsetCents = null;
  if (weightedBookedOffset != null && avgStalledVsP50 != null && avgStalledVsP50 > weightedBookedOffset) {
    targetP50OffsetCents = Math.round((weightedBookedOffset + avgStalledVsP50) / 2);
  } else if (weightedBookedOffset != null) {
    targetP50OffsetCents = weightedBookedOffset;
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
    calibrationSummary = "No booked vs. stalled price spread recorded yet. Sync Hospitable across 2 pulls or decide an Action Draft to calibrate your clearing band vs. PriceLabs P50.";
  }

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
        detail: "Replace sample fixtures with 5–10 real Breckenridge comps so signal tracking learns from live listings.",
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
      action_draft_id: row.action_draft_id ?? null,
      night: row.night,
      date_label: /^\d{4}-\d{2}-\d{2}$/.test(row.night) ? formatDate(row.night) : row.night,
      event_type: row.event_type,
      status: row.status ?? null,
      decided_by: row.decided_by ?? null,
      from_status: row.from_status,
      to_status: row.to_status,
      signal: row.signal,
      action: row.action,
      outcome: row.outcome,
      asking_cents: row.asking_cents,
      asking_label: row.asking_cents == null ? null : formatDollarsCompact(row.asking_cents),
      delta_vs_p50_label: signedDollars(deltaP50),
      note: row.note,
      created_at: row.created_at,
    };
  });

  const totalEvidence = learningEvents.length;
  let maturity = "cold";
  if (conversions.length >= 2 || totalEvidence >= 5) maturity = "active";
  else if (hospitableSyncs.length >= 1 || totalEvidence >= 1) maturity = "warming";

  const summary = {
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
      decided_drafts: decidedDrafts.length,
      approved_drafts: approvedDrafts.length,
      dismissed_drafts: dismissedDrafts.length,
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

  summary.priors = computeLearningPriors(summary);
  return summary;
}

export function learnedSignalNote(learning, signal) {
  if (!learning) return null;
  const stats = learning.by_signal?.[signal];
  const prior = learning.priors?.signal_priors?.[signal];
  if (stats && stats.total_outcomes > 0) {
    const spread = stats.avg_booked_vs_p50_cents != null
      ? ` (booked avg ${signedDollars(stats.avg_booked_vs_p50_cents)} vs P50)`
      : (stats.avg_booked_ask_cents != null ? ` (booked avg ${formatDollarsCompact(stats.avg_booked_ask_cents)})` : "");
    const boostNote = prior && prior.rank_boost !== 0
      ? ` · rank ${prior.rank_boost > 0 ? "+" : ""}${prior.rank_boost}`
      : "";
    return `Learned (${signal.replaceAll("_", " ")}): ${stats.booked}/${stats.total_outcomes} converted (${stats.hit_rate_pct}%)${spread}${boostNote}.`;
  }
  if (prior && prior.approval_rate_pct != null) {
    return `Learned (${signal.replaceAll("_", " ")}): ${prior.approval_rate_pct}% owner approval rate (rank ${prior.rank_boost >= 0 ? "+" : ""}${prior.rank_boost}).`;
  }
  if (learning.pricing_calibration?.target_p50_offset_label) {
    return `Learned clearing band: avg ${learning.pricing_calibration.target_p50_offset_label} vs PriceLabs P50 (n=${learning.pricing_calibration.booked_sample_size}).`;
  }
  return null;
}
