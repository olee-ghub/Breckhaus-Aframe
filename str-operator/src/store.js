import { syncOwnerCalendar } from "./connectors/hospitable.js";
import { presentCompetitors } from "./engine/similarity.js";
import { buildWeeklyPlan } from "./engine/plan.js";
import { weekDates } from "./engine/dates.js";

function flag(value) {
  if (value == null) return null;
  return value ? 1 : 0;
}

export function subjectFrom(property) {
  return {
    ...property,
    amenities: JSON.parse(property.amenities_json),
    hot_tub: property.hot_tub,
    sauna: property.sauna,
  };
}

export async function loadWorkspace(store) {
  const market = await store.get("SELECT * FROM markets WHERE id = ?", ["summit-county"]);
  const property = await store.get("SELECT * FROM properties WHERE id = ?", ["breckhaus-aframe"]);
  const nights = await store.all(
    "SELECT * FROM nights WHERE property_id = ? ORDER BY night",
    [property.id],
  );
  const rows = await store.all(
    "SELECT * FROM competitors WHERE property_id = ? ORDER BY name",
    [property.id],
  );
  const competitors = [];
  for (const row of rows) {
    const signals = await store.all(
      "SELECT * FROM comp_nights WHERE competitor_id = ? ORDER BY night",
      [row.id],
    );
    competitors.push({
      ...row,
      amenities: JSON.parse(row.amenities_json),
      nights: signals,
    });
  }
  const fields = await store.all(
    "SELECT * FROM setup_fields WHERE market_id = ? ORDER BY field_key",
    [market.id],
  );
  const events = await store.all(
    "SELECT * FROM events WHERE market_id = ? ORDER BY starts_on",
    [market.id],
  );
  const presented = presentCompetitors(subjectFrom(property), competitors);
  return { market, property: subjectFrom(property), nights, competitors: presented, fields, events };
}

export async function weeklyPlan(store, env, options = {}) {
  const week = weekDates();
  let hospitable = null;
  if (options.allowLive === true) {
    hospitable = await syncOwnerCalendar({
      store,
      env,
      week,
      fetchImpl: options.fetchImpl,
    });
  }
  const workspace = await loadWorkspace(store);
  const nights = workspace.nights.filter((night) => night.night >= week[0] && night.night <= week[6]);
  const plan = await buildWeeklyPlan({
    week,
    nights,
    competitors: workspace.competitors,
    events: workspace.events,
    env,
    fetchImpl: options.fetchImpl,
    allowLive: options.allowLive === true,
  });
  plan.hospitable = hospitable
    ? {
        ok: Boolean(hospitable.ok),
        live: Boolean(hospitable.live),
        code: hospitable.code ?? null,
        start: hospitable.start ?? null,
        end: hospitable.end ?? null,
        written: hospitable.written ?? 0,
        open: hospitable.open ?? null,
        booked: hospitable.booked ?? null,
        error: hospitable.ok ? null : (hospitable.error ?? null),
        source: hospitable.ok ? "hospitable-calendar" : null,
      }
    : { ok: false, live: false, code: "not_requested", error: null, written: 0 };
  if (hospitable?.ok) {
    plan.pace.label = `${plan.pace.booked} booked and ${plan.pace.open} open from the Hospitable calendar pull.`;
  }
  const id = `${workspace.property.id}:${plan.week_start}`;
  await store.run(
    `INSERT INTO plans (id, property_id, week_start, created_at, provider, mode, plan_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       created_at = excluded.created_at,
       provider = excluded.provider,
       mode = excluded.mode,
       plan_json = excluded.plan_json`,
    [id, workspace.property.id, plan.week_start, new Date().toISOString(), plan.provider, plan.mode, JSON.stringify(plan)],
  );
  return { ...workspace, plan, hospitable };
}

export async function saveCompetitorOverride(store, id, override) {
  const existing = await store.get("SELECT id FROM competitors WHERE id = ?", [id]);
  if (!existing) return false;
  await store.run(
    `UPDATE competitors
     SET included = ?, rank_override = ?, closest_override = ?
     WHERE id = ?`,
    [override.included, override.rank_override, override.closest_override, id],
  );
  return true;
}

export async function competitorCount(store) {
  const row = await store.get("SELECT COUNT(*) AS n FROM competitors");
  return row?.n ?? 0;
}

export async function insertCompetitor(store, competitor, night) {
  await store.run(
    `INSERT INTO competitors (
      id, property_id, name, town, sqft, distance_miles, bedrooms, bathrooms, amenities_json,
      view_label, elevation_ft, year_built, year_renovated, hot_tub, sauna, pet_policy,
      rating, review_count, signal_source, signal_checked, confidence, included, notes
    ) VALUES (?, 'breckhaus-aframe', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    [
      competitor.id,
      competitor.name,
      competitor.town,
      competitor.sqft,
      competitor.distance_miles,
      competitor.bedrooms,
      competitor.bathrooms,
      JSON.stringify(competitor.amenities),
      competitor.view_label,
      competitor.elevation_ft,
      competitor.year_built,
      competitor.year_renovated,
      flag(competitor.hot_tub),
      flag(competitor.sauna),
      competitor.pet_policy,
      competitor.rating,
      competitor.review_count,
      competitor.signal_source,
      competitor.signal_checked,
      competitor.confidence,
      competitor.notes,
    ],
  );
  if (night) {
    await store.run(
      `INSERT INTO comp_nights (competitor_id, night, availability, rate_cents, source, last_checked, confidence)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [competitor.id, night.night, night.availability, night.rate_cents, competitor.signal_source, competitor.signal_checked, competitor.confidence],
    );
  }
}

export function isSampleCompetitor(row) {
  return row?.signal_source !== "owner-entered";
}

export async function removeCompetitor(store, id) {
  const existing = await store.get("SELECT id, signal_source FROM competitors WHERE id = ?", [id]);
  if (!existing) return null;
  await store.run("DELETE FROM comp_nights WHERE competitor_id = ?", [id]);
  await store.run("DELETE FROM competitors WHERE id = ?", [id]);
  return existing;
}

export async function clearSampleCompetitors(store) {
  const samples = await store.all(
    "SELECT id FROM competitors WHERE signal_source != 'owner-entered'",
  );
  for (const row of samples) {
    await store.run("DELETE FROM comp_nights WHERE competitor_id = ?", [row.id]);
    await store.run("DELETE FROM competitors WHERE id = ?", [row.id]);
  }
  return samples.length;
}

export async function curationSummary(store) {
  const rows = await store.all("SELECT signal_source, included FROM competitors");
  const total = rows.length;
  const owner = rows.filter((row) => row.signal_source === "owner-entered").length;
  const samples = total - owner;
  const included = rows.filter((row) => row.included !== 0 && row.included !== false).length;
  return {
    total,
    owner,
    samples,
    included,
    ready: included >= 5 && included <= 10 && samples === 0,
    min: 5,
    max: 10,
  };
}

export async function confirmSetupField(store, fieldKey, { checked, note } = {}) {
  const field = await store.get(
    "SELECT * FROM setup_fields WHERE market_id = ? AND field_key = ?",
    ["summit-county", fieldKey],
  );
  if (!field) return null;
  const lastChecked = checked
    ?? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver" }).format(new Date());
  let value = field.value_json;
  try {
    value = JSON.parse(field.value_json);
  } catch {
    /* keep string */
  }
  if (note) {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    value = `${text}\n\nOwner spot-check note (${lastChecked}): ${note}`.trim();
  }
  await store.run(
    `UPDATE setup_fields
     SET value_json = ?, last_checked = ?, confidence = ?, mode = ?
     WHERE market_id = ? AND field_key = ?`,
    [JSON.stringify(value), lastChecked, "owner_confirmed", "owner_review", "summit-county", fieldKey],
  );
  return {
    field_key: fieldKey,
    last_checked: lastChecked,
    confidence: "owner_confirmed",
    mode: "owner_review",
  };
}

export async function setupReviewSummary(store) {
  const fields = await store.all("SELECT field_key, confidence FROM setup_fields WHERE market_id = ?", ["summit-county"]);
  const events = await store.all("SELECT id, confidence FROM events WHERE market_id = ?", ["summit-county"]);
  const needsReview = fields.filter((field) => field.confidence === "needs_review").map((field) => field.field_key);
  const confirmed = fields.filter((field) => field.confidence === "owner_confirmed").map((field) => field.field_key);
  const eventsNeedReview = events.filter((event) => event.confidence === "needs_review").map((event) => event.id);
  const eventsConfirmed = events.filter((event) => event.confidence === "owner_confirmed").map((event) => event.id);
  return {
    total: fields.length,
    needs_review: needsReview,
    owner_confirmed: confirmed,
    events_total: events.length,
    events_needs_review: eventsNeedReview,
    events_owner_confirmed: eventsConfirmed,
    ready: fields.length > 0 && needsReview.length === 0 && eventsNeedReview.length === 0,
  };
}

export async function updatePropertyProfile(store, propertyId, profile, { checked } = {}) {
  const existing = await store.get("SELECT id FROM properties WHERE id = ?", [propertyId]);
  if (!existing) return null;
  const lastChecked = checked
    ?? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver" }).format(new Date());
  await store.run(
    `UPDATE properties
     SET elevation_ft = ?, year_built = ?, year_renovated = ?, profile_checked = ?
     WHERE id = ?`,
    [profile.elevation_ft, profile.year_built, profile.year_renovated, lastChecked, propertyId],
  );
  return {
    id: propertyId,
    elevation_ft: profile.elevation_ft,
    year_built: profile.year_built,
    year_renovated: profile.year_renovated,
    profile_checked: lastChecked,
  };
}

export async function confirmEvent(store, eventId, { checked, note } = {}) {
  const event = await store.get("SELECT * FROM events WHERE id = ? AND market_id = ?", [eventId, "summit-county"]);
  if (!event) return null;
  const lastChecked = checked
    ?? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver" }).format(new Date());
  const detail = note
    ? `${event.detail}\n\nOwner spot-check note (${lastChecked}): ${note}`.trim()
    : event.detail;
  await store.run(
    `UPDATE events
     SET detail = ?, last_checked = ?, confidence = ?
     WHERE id = ?`,
    [detail, lastChecked, "owner_confirmed", eventId],
  );
  return {
    id: eventId,
    last_checked: lastChecked,
    confidence: "owner_confirmed",
  };
}
