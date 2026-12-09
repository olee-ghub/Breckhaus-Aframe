// SQL persistence layer (SQLite locally, Cloudflare D1 in production).
// All SQL lives here or in store.js; pure domain logic stays under src/engine/*.
import { addDays, SAMPLE_WEEK_START } from "./engine/dates.js";
import { buildFeedbackRecords } from "./engine/feedback.js";
import { computeLearningSummary, diffNightsForLearning } from "./engine/learning.js";

function randomId(prefix) {
  return `${prefix}-${crypto.randomUUID()}`;
}

export async function savePriceLabsSnapshots(store, snapshots = []) {
  let written = 0;
  for (const row of snapshots) {
    await store.run(
      `INSERT INTO pricelabs_snapshots (
         property_id, night, listing_id, pms,
         p25_cents, p50_cents, p75_cents, p90_cents, median_booked_cents,
         rec_price_cents, user_price_cents,
         occupancy_pct, stly_occupancy_pct, new_bookings_pct, demand_desc,
         listings_used, neighborhood_source, synced_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(property_id, night) DO UPDATE SET
         listing_id = excluded.listing_id,
         pms = excluded.pms,
         p25_cents = excluded.p25_cents,
         p50_cents = excluded.p50_cents,
         p75_cents = excluded.p75_cents,
         p90_cents = excluded.p90_cents,
         median_booked_cents = excluded.median_booked_cents,
         rec_price_cents = excluded.rec_price_cents,
         user_price_cents = excluded.user_price_cents,
         occupancy_pct = excluded.occupancy_pct,
         stly_occupancy_pct = excluded.stly_occupancy_pct,
         new_bookings_pct = excluded.new_bookings_pct,
         demand_desc = excluded.demand_desc,
         listings_used = excluded.listings_used,
         neighborhood_source = excluded.neighborhood_source,
         synced_at = excluded.synced_at`,
      [
        row.property_id,
        row.night,
        row.listing_id,
        row.pms,
        row.p25_cents,
        row.p50_cents,
        row.p75_cents,
        row.p90_cents,
        row.median_booked_cents,
        row.rec_price_cents,
        row.user_price_cents,
        row.occupancy_pct,
        row.stly_occupancy_pct,
        row.new_bookings_pct,
        row.demand_desc,
        row.listings_used,
        row.neighborhood_source,
        row.synced_at,
      ],
    );
    written += 1;
  }
  return written;
}

export async function loadPriceLabsSnapshots(
  store,
  {
    propertyId = "breckhaus-aframe",
    start = SAMPLE_WEEK_START,
    end = addDays(SAMPLE_WEEK_START, 6),
  } = {},
) {
  return store.all(
    `SELECT * FROM pricelabs_snapshots
     WHERE property_id = ? AND night >= ? AND night <= ?
     ORDER BY night`,
    [propertyId, start, end],
  );
}

export async function insertSyncEvent(store, event) {
  await store.run(
    `INSERT INTO sync_events (
       id, property_id, vendor, week_start, week_end, ok, written,
       open_count, booked_count, transitions_json, summary, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      event.id || randomId(`sync-${event.vendor || "op"}`),
      event.property_id || "breckhaus-aframe",
      event.vendor,
      event.week_start,
      event.week_end,
      event.ok ? 1 : 0,
      event.written ?? 0,
      event.open_count ?? null,
      event.booked_count ?? null,
      event.transitions_json ?? "[]",
      event.summary ?? "",
      event.created_at || new Date().toISOString(),
    ],
  );
}

export async function loadSyncEvents(store, { propertyId = "breckhaus-aframe", limit = 60 } = {}) {
  return store.all(
    `SELECT * FROM sync_events
     WHERE property_id = ?
     ORDER BY created_at DESC
     LIMIT ?`,
    [propertyId, limit],
  );
}

export async function latestSyncEvent(store, { propertyId = "breckhaus-aframe", vendor } = {}) {
  return store.get(
    `SELECT * FROM sync_events
     WHERE property_id = ? AND vendor = ?
     ORDER BY created_at DESC
     LIMIT 1`,
    [propertyId, vendor],
  );
}

export async function insertLearningEvent(store, event) {
  await store.run(
    `INSERT INTO learning_events (
       id, property_id, night, event_type,
       action_draft_id, domain, owner_bot, status, decided_by,
       from_status, to_status, signal, action,
       asking_cents, pricelabs_p50_cents, pricelabs_rec_cents,
       closest_min_cents, closest_comp_ids_json, handoff_json,
       outcome, note, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      event.id || randomId("learn"),
      event.property_id || "breckhaus-aframe",
      event.night,
      event.event_type,
      event.action_draft_id ?? null,
      event.domain ?? null,
      event.owner_bot ?? null,
      event.status ?? null,
      event.decided_by ?? null,
      event.from_status ?? null,
      event.to_status ?? null,
      event.signal ?? null,
      event.action ?? null,
      event.asking_cents ?? null,
      event.pricelabs_p50_cents ?? null,
      event.pricelabs_rec_cents ?? null,
      event.closest_min_cents ?? null,
      event.closest_comp_ids_json ?? "[]",
      event.handoff_json ?? null,
      event.outcome ?? null,
      event.note ?? null,
      event.created_at || new Date().toISOString(),
    ],
  );
}

export async function loadLearningEvents(store, { propertyId = "breckhaus-aframe", limit = 200 } = {}) {
  return store.all(
    `SELECT * FROM learning_events
     WHERE property_id = ?
     ORDER BY created_at DESC
     LIMIT ?`,
    [propertyId, limit],
  );
}

export async function loadFeedbackLog(store, { propertyId = "breckhaus-aframe", limit = 50 } = {}) {
  return store.all(
    `SELECT * FROM feedback_log
     WHERE property_id = ?
     ORDER BY created_at DESC
     LIMIT ?`,
    [propertyId, limit],
  );
}

export async function insertFeedbackLog(store, row) {
  await store.run(
    `INSERT INTO feedback_log (id, property_id, note, created_at)
     VALUES (?, ?, ?, ?)`,
    [
      row.id || randomId("fb"),
      row.property_id || "breckhaus-aframe",
      row.note,
      row.created_at || new Date().toISOString(),
    ],
  );
}

export async function updateConnectorSlot(store, { vendor, status, instructions }) {
  await store.run(
    `UPDATE connector_slots
     SET status = ?, instructions = ?
     WHERE vendor = ?`,
    [status, instructions, vendor],
  );
}

export async function loadPriorDecisionsByNight(store, { propertyId = "breckhaus-aframe" } = {}) {
  const rows = await store.all(
    `SELECT action_draft_id, night, domain, owner_bot, status, decided_by, action, handoff_json, created_at
     FROM learning_events
     WHERE property_id = ?
       AND status IN ('approved', 'dismissed', 'handoff_written')
     ORDER BY created_at DESC
     LIMIT 200`,
    [propertyId],
  );
  const byNight = {};
  for (const row of rows) {
    if (!row.night || row.night === "general") continue;
    if (!byNight[row.night]) byNight[row.night] = row;
  }
  return byNight;
}

export async function loadLatestDecisionsByDraftId(store, { propertyId = "breckhaus-aframe" } = {}) {
  const rows = await store.all(
    `SELECT action_draft_id, status, decided_by, outcome, created_at
     FROM learning_events
     WHERE property_id = ?
       AND action_draft_id IS NOT NULL
       AND status IN ('approved', 'dismissed', 'handoff_written')
     ORDER BY created_at DESC
     LIMIT 200`,
    [propertyId],
  );
  const byId = {};
  for (const row of rows) {
    if (!byId[row.action_draft_id]) {
      byId[row.action_draft_id] = {
        status: row.status,
        decided_by: row.decided_by,
        decided_at: row.created_at,
        outcome: row.outcome,
      };
    }
  }
  return byId;
}

export async function loadLearningState(
  store,
  { propertyId = "breckhaus-aframe", workspace = null, priceLabs = null } = {},
) {
  const syncEvents = await loadSyncEvents(store, { propertyId });
  const learningEvents = await loadLearningEvents(store, { propertyId });
  const feedbackRows = await loadFeedbackLog(store, { propertyId });
  return computeLearningSummary({
    syncEvents,
    learningEvents,
    feedbackRows,
    workspace,
    priceLabs,
  });
}

export async function recordHospitableSyncOutcomes({
  store,
  propertyId = "breckhaus-aframe",
  week = [],
  previousNights = [],
  nextNights = [],
  competitors = [],
  priceLabsByNight = {},
  syncedAt = new Date().toISOString(),
}) {
  const priorDecisionsByNight = await loadPriorDecisionsByNight(store, { propertyId });
  const diff = diffNightsForLearning({
    propertyId,
    week,
    previousNights,
    nextNights,
    competitors,
    priceLabsByNight,
    priorDecisionsByNight,
    syncedAt,
    idFactory: () => randomId("learn"),
  });

  for (const event of diff.events) {
    await insertLearningEvent(store, event);
  }
  await insertSyncEvent(store, {
    ...diff.sync_event,
    id: randomId("sync-hosp"),
  });

  return {
    transitions: diff.transitions,
    converted: diff.converted,
    reopened: diff.reopened,
    stalled: diff.stalled,
    summary: diff.summary,
  };
}

export async function recordFeedback(
  store,
  input,
  {
    propertyId = "breckhaus-aframe",
    nights = [],
    competitors = [],
    priceLabsByNight = {},
    createdAt = new Date().toISOString(),
  } = {},
) {
  const built = buildFeedbackRecords(input, {
    id: randomId("fb"),
    propertyId,
    nights,
    competitors,
    priceLabsByNight,
    createdAt,
  });
  await insertFeedbackLog(store, built.feedback_row);
  await insertLearningEvent(store, built.learning_row);
  return built.entry;
}
