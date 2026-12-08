import { dollarsToCents, formatCents } from "./dates.js";
import { snapshotContextForNight } from "./learning.js";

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

export function feedbackStatus(learning = null) {
  const total = learning?.counts?.total_events ?? 0;
  const conversions = learning?.counts?.conversions ?? 0;
  const ownerActions = learning?.counts?.owner_actions ?? 0;
  const syncs = learning?.counts?.hospitable_syncs ?? 0;
  const message = total > 0
    ? `Self-learning loop active: ${conversions} booking conversion${conversions === 1 ? "" : "s"}, ${ownerActions} owner action${ownerActions === 1 ? "" : "s"}, across ${syncs} Hospitable sync${syncs === 1 ? "" : "s"}.`
    : "Self-learning loop active and ready. Sync Hospitable across pulls or log an owner move to track booking conversions and calibrate pricing.";
  return {
    built: true,
    status: "active",
    total_events: total,
    conversions,
    owner_actions: ownerActions,
    hospitable_syncs: syncs,
    message,
  };
}

export function parseFeedbackInput(form) {
  const get = (key) => (typeof form?.get === "function" ? form.get(key) : form?.[key]);
  const nightRaw = String(get("night") ?? "").trim();
  if (nightRaw && !/^\d{4}-\d{2}-\d{2}$/.test(nightRaw)) {
    return { error: "Night must be YYYY-MM-DD or left blank for a general note." };
  }
  const actionRaw = String(get("action") ?? "note").trim() || "note";
  if (!ACTION_SET.has(actionRaw)) {
    return { error: `Action must be one of: ${FEEDBACK_ACTIONS.join(", ")}.` };
  }
  const outcomeRaw = String(get("outcome") ?? "").trim();
  if (outcomeRaw && !OUTCOME_SET.has(outcomeRaw)) {
    return { error: `Outcome must be one of: ${FEEDBACK_OUTCOMES.join(", ")}, or blank.` };
  }
  const note = String(get("note") ?? "").trim();
  if (note.length > 500) {
    return { error: "Feedback notes stay under 500 characters." };
  }
  if (!nightRaw && !note && actionRaw === "note") {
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
  return {
    night: nightRaw || "general",
    action: actionRaw,
    outcome: outcomeRaw || (actionRaw === "followed_move" || actionRaw === "adjusted_rate" ? "pending" : null),
    asking_cents: askingCents,
    note: note || null,
  };
}

export async function recordFeedback(store, input, {
  propertyId = "breckhaus-aframe",
  nights = [],
  competitors = [],
  priceLabsByNight = {},
  createdAt = new Date().toISOString(),
} = {}) {
  const id = `fb-${crypto.randomUUID()}`;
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

  const summaryParts = [
    input.night !== "general" ? input.night : "general",
    input.action.replaceAll("_", " "),
    askingCents != null ? formatCents(askingCents) : null,
    input.outcome ? `outcome:${input.outcome}` : null,
    input.note || null,
  ].filter(Boolean);
  const logLine = summaryParts.join(" · ");

  await store.run(
    `INSERT INTO feedback_log (id, property_id, note, created_at)
     VALUES (?, ?, ?, ?)`,
    [id, propertyId, logLine, createdAt],
  );

  await store.run(
    `INSERT INTO learning_events (
       id, property_id, night, event_type, from_status, to_status,
       signal, action, asking_cents, pricelabs_p50_cents, pricelabs_rec_cents,
       closest_min_cents, closest_comp_ids_json, outcome, note, created_at
     ) VALUES (?, ?, ?, 'owner_feedback', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      propertyId,
      input.night,
      nightRow?.status ?? null,
      input.outcome === "booked" ? "booked" : (nightRow?.status ?? null),
      ctx.signal,
      input.action,
      askingCents,
      ctx.pricelabs_p50_cents,
      ctx.pricelabs_rec_cents,
      ctx.closest_min_cents,
      JSON.stringify(ctx.closest_comp_ids),
      input.outcome,
      input.note || logLine,
      createdAt,
    ],
  );

  return {
    id,
    property_id: propertyId,
    night: input.night,
    action: input.action,
    outcome: input.outcome,
    signal: ctx.signal,
    asking_cents: askingCents,
    pricelabs_p50_cents: ctx.pricelabs_p50_cents,
    note: input.note || logLine,
    created_at: createdAt,
  };
}
