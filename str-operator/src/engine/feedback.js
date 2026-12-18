// Pure feedback and Action Draft decision engine. Zero DB, HTTP, or Node dependencies.
import {
  ACTION_STATUSES,
  DECISION_ACTORS,
  actionDraftId,
  createActionDraft,
  domainAndBotForSignal,
  severityFromSignal,
} from "./actions.js";
import { dollarsToCents, formatDollarsCompact } from "./dates.js";
import { promoteDecisionToHandoff } from "./handoff.js";
import { snapshotContextForNight } from "./signals.js";

export const FEEDBACK_ACTIONS = [
  "followed_move",
  "adjusted_rate",
  "held_rate",
  "posted_ig",
  "dismissed",
  "note",
];

export const FEEDBACK_OUTCOMES = ["booked", "still_open", "pending"];

const ACTION_SET = new Set(FEEDBACK_ACTIONS);
const OUTCOME_SET = new Set(FEEDBACK_OUTCOMES);
const STATUS_SET = new Set(ACTION_STATUSES);
const ACTOR_SET = new Set(DECISION_ACTORS);

export function feedbackStatus(learning = null) {
  const total = learning?.counts?.total_events ?? 0;
  const conversions = learning?.counts?.conversions ?? 0;
  const ownerActions = learning?.counts?.owner_actions ?? 0;
  const decided = learning?.counts?.decided_drafts ?? 0;
  const syncs = learning?.counts?.hospitable_syncs ?? 0;
  const message = total > 0
    ? `Self-learning loop active: ${conversions} booking conversion${conversions === 1 ? "" : "s"}, ${decided} decided draft${decided === 1 ? "" : "s"}, ${ownerActions} owner action${ownerActions === 1 ? "" : "s"} across ${syncs} Hospitable sync${syncs === 1 ? "" : "s"}.`
    : "Self-learning loop active and ready. Sync Hospitable across pulls or decide an Action Draft to track booking conversions and calibrate pricing.";
  return {
    built: true,
    status: "active",
    total_events: total,
    conversions,
    decided_drafts: decided,
    owner_actions: ownerActions,
    hospitable_syncs: syncs,
    message,
  };
}

export function deriveStatusFromAction(action, explicitStatus = null) {
  if (explicitStatus && STATUS_SET.has(explicitStatus)) return explicitStatus;
  if (action === "dismissed") return "dismissed";
  if (action === "followed_move" || action === "adjusted_rate" || action === "posted_ig") {
    return "approved";
  }
  return "pending";
}

export function parseFeedbackInput(form) {
  const get = (key) => (typeof form?.get === "function" ? form.get(key) : form?.[key]);
  const nightRaw = String(get("night") ?? get("target_date") ?? "").trim();
  if (nightRaw && nightRaw !== "general" && !/^\d{4}-\d{2}-\d{2}$/.test(nightRaw)) {
    return { error: "Night must be YYYY-MM-DD or left blank for a general note." };
  }
  const statusRaw = String(get("status") ?? "").trim().toLowerCase();
  if (statusRaw && !STATUS_SET.has(statusRaw)) {
    return { error: `Status must be one of: ${ACTION_STATUSES.join(", ")}.` };
  }
  const actionFallback = statusRaw === "dismissed"
    ? "dismissed"
    : (statusRaw === "approved" || statusRaw === "handoff_written" ? "followed_move" : "note");
  const actionRaw = String(get("action") ?? actionFallback).trim() || actionFallback;
  if (!ACTION_SET.has(actionRaw)) {
    return { error: `Action must be one of: ${FEEDBACK_ACTIONS.join(", ")}.` };
  }
  const outcomeRaw = String(get("outcome") ?? "").trim();
  if (outcomeRaw && !OUTCOME_SET.has(outcomeRaw)) {
    return { error: `Outcome must be one of: ${FEEDBACK_OUTCOMES.join(", ")}, or blank.` };
  }
  const decidedByRaw = String(get("decided_by") ?? "").trim().toLowerCase();
  if (decidedByRaw && !ACTOR_SET.has(decidedByRaw)) {
    return { error: `decided_by must be one of: ${DECISION_ACTORS.join(", ")}, or blank.` };
  }
  const note = String(get("note") ?? "").trim();
  if (note.length > 500) {
    return { error: "Feedback notes stay under 500 characters." };
  }
  if (!nightRaw && !note && actionRaw === "note" && !statusRaw) {
    return { error: "Provide a night, an action, or a short note to log feedback." };
  }
  let askingCents = null;
  const askingRaw = get("asking_cents");
  if (askingRaw != null && String(askingRaw).trim() !== "") {
    const parsed = Number(askingRaw);
    if (!Number.isInteger(parsed) || parsed < 0) {
      return { error: "asking_cents must be a non-negative integer." };
    }
    askingCents = parsed;
  } else if (get("asking") != null && String(get("asking")).trim() !== "") {
    const rate = dollarsToCents(get("asking"));
    if (rate.error) return { error: rate.error };
    askingCents = rate.cents;
  }
  const draftId = String(get("action_draft_id") ?? get("id") ?? "").trim() || null;
  const status = deriveStatusFromAction(actionRaw, statusRaw || null);
  return {
    action_draft_id: draftId,
    night: nightRaw || "general",
    action: actionRaw,
    status,
    decided_by: decidedByRaw || (status === "approved" || status === "dismissed" ? "oliver" : null),
    outcome: outcomeRaw || (actionRaw === "followed_move" || actionRaw === "adjusted_rate" ? "pending" : null),
    asking_cents: askingCents,
    note: note || null,
  };
}

// Pure builder: produces standardized Action Draft + DB rows ready for persistence in repo.js.
export function buildFeedbackRecords(input, {
  id = `fb-${Math.random().toString(36).slice(2, 10)}`,
  propertyId = "breckhaus-aframe",
  nights = [],
  competitors = [],
  priceLabsByNight = {},
  createdAt = new Date().toISOString(),
} = {}) {
  const nightRow = input.night !== "general"
    ? nights.find((row) => row.night === input.night) ?? null
    : null;
  const askingCents = input.asking_cents ?? nightRow?.asking_cents ?? null;
  const closest = competitors.filter((row) => row.included && row.closest);
  const ctx = input.night !== "general"
    ? snapshotContextForNight({
        night: input.night,
        askingCents,
        closest,
        priceLabsByNight,
      })
    : {
        signal: null,
        closest_min_cents: null,
        pricelabs_p50_cents: null,
        pricelabs_rec_cents: null,
        closest_comp_ids: [],
      };

  const { domain, owner_bot } = input.action === "posted_ig"
    ? { domain: "marketing", owner_bot: "cortana" }
    : domainAndBotForSignal(ctx.signal);
  const draftId = input.action_draft_id || actionDraftId({
    propertyId,
    targetDate: input.night,
    domain,
  });

  const summaryParts = [
    input.night !== "general" ? input.night : "general",
    input.action.replaceAll("_", " "),
    askingCents != null ? formatDollarsCompact(askingCents) : null,
    input.status ? `status:${input.status}` : null,
    input.decided_by ? `by:${input.decided_by}` : null,
    input.outcome ? `outcome:${input.outcome}` : null,
    input.note || null,
  ].filter(Boolean);
  const logLine = summaryParts.join(" · ");

  const handoffPayload = {
    property_id: propertyId,
    night: input.night,
    signal: ctx.signal,
    action: input.action,
    asking_cents: askingCents,
    pricelabs_p50_cents: ctx.pricelabs_p50_cents,
    pricelabs_rec_cents: ctx.pricelabs_rec_cents,
    closest_min_cents: ctx.closest_min_cents,
    outcome: input.outcome,
    note: input.note,
  };

  const seedDraft = createActionDraft({
    id: draftId,
    property_id: propertyId,
    domain,
    owner_bot,
    target_date: input.night,
    severity: severityFromSignal(ctx.signal),
    title: `${input.action.replaceAll("_", " ")} (${input.night})`,
    rationale: input.note || logLine,
    proposed_action: input.action.replaceAll("_", " "),
    status: input.status,
    decided_by: input.decided_by,
    decided_at: input.decided_by ? createdAt : null,
    outcome: input.outcome,
    handoff_payload: handoffPayload,
  });

  // Phase 1: Approve writes an owning-bot handoff document; dismissals do not.
  const promoted = promoteDecisionToHandoff(seedDraft, {
    status: input.status,
    decidedBy: input.decided_by,
    note: input.note || logLine,
    writtenAt: createdAt,
  });
  const actionDraft = promoted.action_draft;
  const finalStatus = promoted.status;
  const handoffDoc = promoted.handoff;
  const persistedHandoff = handoffDoc ?? handoffPayload;

  const eventType = finalStatus === "approved" || finalStatus === "dismissed" || finalStatus === "handoff_written"
    ? "action_decision"
    : "owner_feedback";

  return {
    entry: {
      id,
      property_id: propertyId,
      night: input.night,
      action: input.action,
      status: finalStatus,
      decided_by: actionDraft.decided_by,
      outcome: input.outcome,
      signal: ctx.signal,
      asking_cents: askingCents,
      pricelabs_p50_cents: ctx.pricelabs_p50_cents,
      note: input.note || logLine,
      created_at: createdAt,
      action_draft: actionDraft,
      handoff: handoffDoc,
    },
    action_draft: actionDraft,
    handoff: handoffDoc,
    feedback_row: {
      id,
      property_id: propertyId,
      note: logLine,
      created_at: createdAt,
    },
    learning_row: {
      id,
      property_id: propertyId,
      night: input.night,
      event_type: eventType,
      action_draft_id: draftId,
      domain,
      owner_bot,
      status: finalStatus,
      decided_by: actionDraft.decided_by,
      from_status: nightRow?.status ?? null,
      to_status: input.outcome === "booked" ? "booked" : (nightRow?.status ?? null),
      signal: ctx.signal,
      action: input.action,
      asking_cents: askingCents,
      pricelabs_p50_cents: ctx.pricelabs_p50_cents,
      pricelabs_rec_cents: ctx.pricelabs_rec_cents,
      closest_min_cents: ctx.closest_min_cents,
      closest_comp_ids_json: JSON.stringify(ctx.closest_comp_ids),
      handoff_json: JSON.stringify(persistedHandoff),
      outcome: input.outcome,
      note: input.note || logLine,
      created_at: createdAt,
    },
  };
}
