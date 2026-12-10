import { fetchAvalaraOwnerTax } from "./connectors/avalara.js";
import { loadDemandFeeds } from "./connectors/demandFeeds.js";
import { HOSPITABLE_SECRET, syncOwnerCalendar } from "./connectors/hospitable.js";
import { PRICELABS_SECRET, syncPriceLabsComps } from "./connectors/pricelabs.js";
import { formatCents, rollingDates, weekDates } from "./engine/dates.js";
import { resolveLocationProfile } from "./engine/locationProfile.js";
import { buildWeeklyPlan } from "./engine/plan.js";
import { authorizeAskingUpdate } from "./engine/pricingAuth.js";
import { buildPriceLabsSummary } from "./engine/pricelabs.js";
import { presentCompetitors } from "./engine/similarity.js";
import {
  latestSyncEvent,
  loadLatestDecisionsByDraftId,
  loadLearningState,
  loadPriceLabsSnapshots,
} from "./repo.js";
import { secretPresent } from "./secrets.js";

export const DEFAULT_PROPERTY_ID = "breckhaus-aframe";

export function resolveWindow({ start, days, week } = {}) {
  if (Array.isArray(week) && week.length) return week;
  if (start || days != null) return rollingDates({ start, days });
  return weekDates();
}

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

export async function loadWorkspace(store, { propertyId = DEFAULT_PROPERTY_ID, marketId = "summit-county" } = {}) {
  const market = await store.get("SELECT * FROM markets WHERE id = ?", [marketId]);
  const property = await store.get("SELECT * FROM properties WHERE id = ?", [propertyId]);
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

export async function latestSyncExtras(store, { propertyId = DEFAULT_PROPERTY_ID, week } = {}) {
  const windowDates = resolveWindow({ week });
  const hosp = await latestSyncEvent(store, { propertyId, vendor: "hospitable" });
  const pl = await latestSyncEvent(store, { propertyId, vendor: "pricelabs" });
  const plSnapshots = await loadPriceLabsSnapshots(store, {
    propertyId,
    start: windowDates[0],
    end: windowDates[windowDates.length - 1],
  });
  return {
    hospitable: hosp
      ? {
          ok: Boolean(hosp.ok),
          live: Boolean(hosp.ok),
          code: hosp.ok ? "ok" : "error",
          start: hosp.week_start,
          end: hosp.week_end,
          written: hosp.written,
          open: hosp.open_count,
          booked: hosp.booked_count,
          error: hosp.ok ? null : hosp.summary,
          synced_at: hosp.created_at,
        }
      : null,
    pricelabs: plSnapshots.length
      ? {
          ok: true,
          live: true,
          connected: true,
          code: "ok",
          start: pl?.week_start ?? plSnapshots[0].night,
          end: pl?.week_end ?? plSnapshots[plSnapshots.length - 1].night,
          written: plSnapshots.length,
          listings_used: plSnapshots[0].listings_used,
          synced_at: plSnapshots[0].synced_at,
          error: null,
        }
      : (pl
          ? {
              ok: Boolean(pl.ok),
              live: Boolean(pl.ok),
              connected: Boolean(pl.ok),
              code: pl.ok ? "ok" : "error",
              start: pl.week_start,
              end: pl.week_end,
              written: pl.written,
              synced_at: pl.created_at,
              error: pl.ok ? null : pl.summary,
            }
          : null),
  };
}

export async function weeklyPlan(store, env, options = {}) {
  const propertyId = options.propertyId || DEFAULT_PROPERTY_ID;
  const week = resolveWindow({ start: options.start, days: options.days, week: options.week });
  const weekStart = week[0];
  const weekEnd = week[week.length - 1];
  let hospitable = null;
  let pricelabsSync = null;
  if (options.allowLive === true) {
    hospitable = await syncOwnerCalendar({
      store,
      env,
      propertyId,
      week,
      fetchImpl: options.fetchImpl,
    });
    if (secretPresent(env, PRICELABS_SECRET)) {
      const property = await store.get("SELECT bedrooms FROM properties WHERE id = ?", [propertyId]);
      pricelabsSync = await syncPriceLabsComps({
        store,
        env,
        propertyId,
        week,
        bedrooms: property?.bedrooms ?? 3,
        fetchImpl: options.fetchImpl,
      });
    }
  }
  const workspace = await loadWorkspace(store, { propertyId });
  const nights = workspace.nights.filter((night) => night.night >= weekStart && night.night <= weekEnd);
  const plSnapshots = await loadPriceLabsSnapshots(store, {
    propertyId: workspace.property.id,
    start: weekStart,
    end: weekEnd,
  });
  const priceLabs = buildPriceLabsSummary(plSnapshots, nights);
  const learning = await loadLearningState(store, {
    propertyId: workspace.property.id,
    workspace,
    priceLabs,
  });
  const decisionsByDraftId = await loadLatestDecisionsByDraftId(store, {
    propertyId: workspace.property.id,
  });
  const locationProfile = resolveLocationProfile({
    propertyId: workspace.property.id,
    property: workspace.property,
  });
  let avalara;
  let demandFeeds;
  if (options.allowLive === true) {
    avalara = await fetchAvalaraOwnerTax({
      env,
      fetchImpl: options.fetchImpl,
    });
    demandFeeds = await loadDemandFeeds({
      env,
      week,
      fetchImpl: options.fetchImpl,
      allowLive: true,
    });
  } else {
    avalara = {
      connected: false,
      location_id: null,
      marketplace: "direct",
      stack: null,
      message: secretPresent(env, "AVALARA_MYLODGETAX_API_KEY")
        ? "Avalara key stored — refresh the week to pull live owner tax rates."
        : "Avalara MyLodgeTax not configured.",
      code: secretPresent(env, "AVALARA_MYLODGETAX_API_KEY") ? "not_requested" : "not_configured",
    };
    demandFeeds = await loadDemandFeeds({
      env,
      week,
      allowLive: false,
    });
  }
  const plan = await buildWeeklyPlan({
    propertyId: workspace.property.id,
    week,
    nights,
    competitors: workspace.competitors,
    events: workspace.events,
    priceLabs,
    learning,
    decisionsByDraftId,
    property: workspace.property,
    locationProfile,
    avalara,
    demandFeeds,
    env,
    fetchImpl: options.fetchImpl,
    allowLive: options.allowLive === true,
  });
  plan.learning = learning;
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
        transitions: hospitable.learning?.transitions ?? [],
      }
    : { ok: false, live: false, code: "not_requested", error: null, written: 0 };
  const hasLiveCalendar = Boolean(hospitable?.ok)
    || (nights.length > 0 && nights.every((night) => night.source === "hospitable-calendar"));
  if (hasLiveCalendar) {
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
  return { ...workspace, plan, hospitable, pricelabs: pricelabsSync ?? priceLabs, learning };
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

export async function updateCompetitor(store, id, competitor) {
  const existing = await store.get("SELECT id FROM competitors WHERE id = ?", [id]);
  if (!existing) return null;
  await store.run(
    `UPDATE competitors SET
      name = ?, town = ?, sqft = ?, distance_miles = ?, bedrooms = ?, bathrooms = ?, amenities_json = ?,
      view_label = ?, elevation_ft = ?, year_built = ?, year_renovated = ?, hot_tub = ?, sauna = ?, pet_policy = ?,
      rating = ?, review_count = ?, signal_source = ?, signal_checked = ?, confidence = ?, notes = ?
     WHERE id = ?`,
    [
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
      id,
    ],
  );
  return { id };
}

export async function upsertCompetitorNight(store, competitorId, night, meta) {
  const existing = await store.get("SELECT id FROM competitors WHERE id = ?", [competitorId]);
  if (!existing) return null;
  await store.run(
    `INSERT INTO comp_nights (competitor_id, night, availability, rate_cents, source, last_checked, confidence)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(competitor_id, night) DO UPDATE SET
       availability = excluded.availability,
       rate_cents = excluded.rate_cents,
       source = excluded.source,
       last_checked = excluded.last_checked,
       confidence = excluded.confidence`,
    [
      competitorId,
      night.night,
      night.availability,
      night.rate_cents,
      meta.source,
      meta.checked,
      meta.confidence,
    ],
  );
  return { competitor_id: competitorId, night: night.night };
}

export async function clearAllCompetitors(store) {
  await store.run("DELETE FROM comp_nights");
  await store.run("DELETE FROM competitors");
}

export async function importCompetitorSet(store, competitors, { checked, replace = false } = {}) {
  if (replace) await clearAllCompetitors(store);
  const count = await competitorCount(store);
  if (count + competitors.length > 10) {
    return { ok: false, error: `Import would pass 10 competitors (${count} already in the set).` };
  }
  let written = 0;
  let nights = 0;
  for (const row of competitors) {
    const existing = await store.get("SELECT id FROM competitors WHERE id = ?", [row.id]);
    const competitor = {
      id: row.id,
      name: row.name,
      town: row.town,
      sqft: row.sqft,
      distance_miles: row.distance_miles,
      bedrooms: row.bedrooms,
      bathrooms: row.bathrooms,
      amenities: row.amenities,
      view_label: row.view_label,
      elevation_ft: row.elevation_ft,
      year_built: row.year_built,
      year_renovated: row.year_renovated,
      hot_tub: row.hot_tub,
      sauna: row.sauna,
      pet_policy: row.pet_policy,
      rating: row.rating,
      review_count: row.review_count,
      signal_source: "owner-entered",
      signal_checked: checked,
      confidence: "owner",
      notes: row.notes,
    };
    if (existing) {
      await updateCompetitor(store, row.id, competitor);
      await store.run(
        `UPDATE competitors
         SET included = ?, rank_override = ?, closest_override = ?
         WHERE id = ?`,
        [row.included ?? 1, row.rank_override ?? null, row.closest_override ?? null, row.id],
      );
    } else {
      await insertCompetitor(store, competitor, null);
      await store.run(
        `UPDATE competitors
         SET included = ?, rank_override = ?, closest_override = ?
         WHERE id = ?`,
        [row.included ?? 1, row.rank_override ?? null, row.closest_override ?? null, row.id],
      );
    }
    for (const night of row.nights ?? []) {
      await upsertCompetitorNight(store, row.id, night, {
        source: "owner-entered",
        checked,
        confidence: "owner",
      });
      nights += 1;
    }
    written += 1;
  }
  return { ok: true, written, nights, replaced: Boolean(replace) };
}

export async function confirmAllSetup(store, { checked, note } = {}) {
  const fields = await store.all(
    "SELECT field_key FROM setup_fields WHERE market_id = ? AND confidence = ?",
    ["summit-county", "needs_review"],
  );
  const events = await store.all(
    "SELECT id FROM events WHERE market_id = ? AND confidence = ?",
    ["summit-county", "needs_review"],
  );
  for (const field of fields) {
    await confirmSetupField(store, field.field_key, { checked, note });
  }
  for (const event of events) {
    await confirmEvent(store, event.id, { checked, note });
  }
  return {
    fields: fields.length,
    events: events.length,
    checked,
  };
}

export function exportCompetitorSet(competitors, curation) {
  return {
    exported_at: new Date().toISOString(),
    market: "summit-county",
    property_id: "breckhaus-aframe",
    curation,
    competitors: competitors.map((row) => ({
      id: row.id,
      name: row.name,
      town: row.town,
      sqft: row.sqft,
      distance_miles: row.distance_miles,
      bedrooms: row.bedrooms,
      bathrooms: row.bathrooms,
      amenities: row.amenities,
      view_label: row.view_label,
      elevation_ft: row.elevation_ft,
      year_built: row.year_built,
      year_renovated: row.year_renovated,
      hot_tub: row.hot_tub,
      sauna: row.sauna,
      pet_policy: row.pet_policy,
      rating: row.rating,
      review_count: row.review_count,
      signal_source: row.signal_source,
      signal_checked: row.signal_checked,
      confidence: row.confidence,
      included: row.included,
      rank_override: row.rank_override,
      closest_override: row.closest_override,
      notes: row.notes,
      nights: (row.nights ?? []).map((night) => ({
        night: night.night,
        availability: night.availability,
        rate_cents: night.rate_cents,
        source: night.source,
        last_checked: night.last_checked,
        confidence: night.confidence,
      })),
    })),
  };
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

export async function updateNightAsking(
  store,
  propertyId,
  night,
  askingCents,
  {
    authorizedBy = null,
    suggestedCents = null,
    source = "manual",
  } = {},
) {
  const existing = await store.get(
    "SELECT property_id, night, status, asking_cents, source FROM nights WHERE property_id = ? AND night = ?",
    [propertyId, night],
  );
  if (!existing) return null;

  const auth = authorizeAskingUpdate({
    previousCents: existing.asking_cents,
    nextCents: askingCents,
    suggestedCents,
    authorizedBy,
    source,
  });
  if (!auth.allowed) {
    return {
      error: auth.reason,
      requires_authorization: true,
      property_id: propertyId,
      night,
      previous_asking_cents: existing.asking_cents,
      requested_asking_cents: askingCents,
    };
  }

  await store.run(
    `UPDATE nights
     SET asking_cents = ?
     WHERE property_id = ? AND night = ?`,
    [askingCents, propertyId, night],
  );
  return {
    property_id: propertyId,
    night,
    status: existing.status,
    asking_cents: askingCents,
    source: existing.source,
    authorized_by: auth.authorized_by,
    authorization_note: auth.reason,
  };
}

export async function propertyProfileGaps(store, propertyId = "breckhaus-aframe") {
  const property = await store.get(
    "SELECT elevation_ft, year_built, year_renovated FROM properties WHERE id = ?",
    [propertyId],
  );
  if (!property) {
    return { elevation_ft: true, year_built: true, year_renovated: true, ready: false };
  }
  const gaps = {
    elevation_ft: property.elevation_ft == null,
    year_built: property.year_built == null,
    year_renovated: property.year_renovated == null,
  };
  return {
    ...gaps,
    ready: !gaps.elevation_ft && !gaps.year_built && !gaps.year_renovated,
  };
}

export async function buildReadiness(store, env = {}, { propertyId = DEFAULT_PROPERTY_ID, week } = {}) {
  const windowDates = resolveWindow({ week });
  const curation = await curationSummary(store);
  const review = await setupReviewSummary(store);
  const profile = await propertyProfileGaps(store, propertyId);
  const hospitableKey = secretPresent(env, HOSPITABLE_SECRET);
  const priceLabsKey = secretPresent(env, PRICELABS_SECRET);
  const nights = await store.all(
    "SELECT night, status, asking_cents, source FROM nights WHERE property_id = ? ORDER BY night",
    [propertyId],
  );
  const plSnapshots = await loadPriceLabsSnapshots(store, {
    propertyId,
    start: windowDates[0],
    end: windowDates[windowDates.length - 1],
  });
  const priceLabs = buildPriceLabsSummary(plSnapshots, nights);
  const learning = await loadLearningState(store, { propertyId, priceLabs });
  const openMissingAsk = nights.filter((night) => night.status === "open" && night.asking_cents == null);
  const plSynced = plSnapshots.length > 0;
  const learningActive = learning.counts.hospitable_syncs > 0 || learning.counts.total_events > 0;
  const checklist = [
    {
      id: "competitors",
      label: "Owner-curated competitor set (5 to 10, no samples)",
      ready: curation.ready,
      detail: curation.ready
        ? `${curation.included} included`
        : `${curation.samples} samples, ${curation.owner} owner-entered, ${curation.included} included`,
    },
    {
      id: "setup",
      label: "Rules, tax, and events spot-checked",
      ready: review.ready,
      detail: review.ready
        ? "All owner-confirmed"
        : `${review.needs_review.length} fields and ${review.events_needs_review.length} events still need review`,
    },
    {
      id: "profile",
      label: "Breckhaus year and elevation filled",
      ready: profile.ready,
      detail: profile.ready
        ? "Elevation, year built, and renovation on file"
        : [
            profile.elevation_ft ? "elevation" : null,
            profile.year_built ? "year built" : null,
            profile.year_renovated ? "renovation" : null,
          ].filter(Boolean).join(", ") + " still blank",
    },
    {
      id: "hospitable",
      label: "Hospitable read-only key stored",
      ready: hospitableKey,
      detail: hospitableKey
        ? "HOSPITABLE_API_KEY is present for calendar sync"
        : "Calendar stays on sample nights until the key is stored",
    },
    {
      id: "pricelabs",
      label: "PriceLabs read-only comps synced",
      ready: priceLabsKey && plSynced,
      detail: plSynced
        ? `${plSnapshots.length} nights synced (${priceLabs.listings_used ?? "?"} nearby 3BR comps)`
        : (priceLabsKey
            ? "PRICELABS_API_KEY is stored — click Sync PriceLabs to pull live percentiles"
            : "Store PRICELABS_API_KEY to pull nearby 3BR percentiles and occupancy"),
    },
    {
      id: "learning",
      label: "Self-learning loop capturing outcomes",
      ready: learningActive,
      detail: learningActive
        ? `${learning.counts.conversions} booked, ${learning.counts.stalled_open} still open, ${learning.counts.owner_actions} owner action${learning.counts.owner_actions === 1 ? "" : "s"} across ${learning.counts.hospitable_syncs} sync${learning.counts.hospitable_syncs === 1 ? "" : "s"}`
        : "Sync Hospitable or log an owner move to start tracking booking conversions",
    },
    {
      id: "avalara_tax",
      label: "Avalara MyLodgeTax keyed (US lodging)",
      ready: secretPresent(env, "AVALARA_MYLODGETAX_API_KEY")
        && secretPresent(env, "AVALARA_MYLODGETAX_LOCATION_ID"),
      detail: secretPresent(env, "AVALARA_MYLODGETAX_API_KEY")
        && secretPresent(env, "AVALARA_MYLODGETAX_LOCATION_ID")
        ? "MyLodgeTax credentials present — refresh for live owner rates"
        : "Advisory sample/public stack until AVALARA_MYLODGETAX_API_KEY + LOCATION_ID are stored",
    },
    {
      id: "demand_feeds",
      label: "Demand feeds enabled (weather/roads/flights/events)",
      ready: secretPresent(env, "OPEN_METEO_ENABLED")
        || secretPresent(env, "CDOT_COTRIP_API_KEY")
        || secretPresent(env, "AVIATIONSTACK_API_KEY")
        || secretPresent(env, "FLIGHTAWARE_API_KEY")
        || secretPresent(env, "TICKETMASTER_API_KEY"),
      detail: "Optional — sample events still drive demand drafts; live feeds unlock richer signals",
    },
    {
      id: "asking_rates",
      label: "Open nights have an asking rate",
      ready: openMissingAsk.length === 0,
      detail: openMissingAsk.length === 0
        ? "Every open night has an asking rate"
        : `${openMissingAsk.length} open night${openMissingAsk.length === 1 ? "" : "s"} missing an asking rate`,
    },
  ];
  return {
    ready: checklist.every((item) => item.ready),
    ready_count: checklist.filter((item) => item.ready).length,
    total_count: checklist.length,
    checklist,
    curation,
    review,
    profile,
    hospitable_key: hospitableKey,
    pricelabs_key: priceLabsKey,
    pricelabs_synced_nights: plSnapshots.length,
    learning_maturity: learning.maturity,
    open_nights_missing_ask: openMissingAsk.map((night) => night.night),
  };
}

export function buildOnePagerMetrics({ workspace, plan, readiness }) {
  const openNights = workspace.nights.filter((night) => night.status === "open");
  const openAsks = openNights.map((night) => night.asking_cents).filter((value) => value != null);
  const avgOpenAskCents = openAsks.length
    ? Math.round(openAsks.reduce((sum, value) => sum + value, 0) / openAsks.length)
    : null;
  const pl = plan.price_labs;
  const learning = plan.learning;
  return {
    week_start: plan.week_start,
    week_end: plan.week_end,
    calendar_live: workspace.nights.length > 0 && workspace.nights.every((night) => night.source === "hospitable-calendar"),
    pace: {
      booked: plan.pace.booked,
      open: plan.pace.open,
      nights: plan.pace.nights,
      open_dates: openNights.map((night) => night.night),
      label: plan.pace.label,
    },
    avg_open_ask_cents: avgOpenAskCents,
    avg_open_ask_label: avgOpenAskCents == null ? null : formatCents(avgOpenAskCents),
    pricelabs: pl,
    learning,
    priors: plan.priors,
    actions: plan.actions ?? [],
    top_moves: plan.items.map((item) => ({
      rank: item.rank,
      date: item.date,
      date_label: item.date_label,
      signal: item.signal,
      rank_boost: item.rank_boost,
      effective_score: item.effective_score,
      asking_cents: item.asking_cents,
      asking_label: item.asking_label,
      calibrated_target_cents: item.calibrated_target_cents,
      calibrated_target_label: item.calibrated_target_label,
      what: item.what,
      why: item.why,
      move: item.move,
      learned_note: item.learned_note,
      pricelabs: item.pricelabs,
      comps: item.comps,
      action_draft: item.action_draft,
    })),
    readiness,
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
