import { CONNECTORS } from "./connectors/slots.js";
import { discoverMarket } from "./engine/discover.js";
import { normalizeRecords } from "./engine/normalize.js";
import { ingestPublicSnapshot } from "./engine/snapshots.js";

const PROPERTY_SOURCE = "Listing copy in this repo (live-assets/index.html): 2,700 sq ft, 3 bedroom, 3 bath, hot tub, barrel sauna, Mt. Quandary, no pets, Breckenridge. Year built and elevation are not on that page and stay blank.";

const OWNER_NIGHTS = [
  ["2026-12-14", "booked", null],
  ["2026-12-15", "booked", null],
  ["2026-12-16", "open", 40000],
  ["2026-12-17", "open", 52000],
  ["2026-12-18", "booked", null],
  ["2026-12-19", "open", 61000],
  ["2026-12-20", "open", 58000],
];

function bit(value) {
  if (value == null) return null;
  return value ? 1 : 0;
}

export async function seed(store, samples, env = {}) {
  const existing = await store.get("SELECT id FROM markets WHERE id = ?", ["summit-county"]);
  if (existing) return { seeded: false };

  await store.run(
    `INSERT INTO markets (id, name, region, currency, language, hardcoded)
     VALUES ('summit-county', 'Summit County', 'Colorado', 'USD', 'en', 1)`,
  );
  await store.run(
    `INSERT INTO properties (
      id, market_id, name, town, sqft, bedrooms, bathrooms, amenities_json,
      view_label, elevation_ft, year_built, year_renovated, hot_tub, sauna, pet_policy,
      profile_source, profile_checked
    ) VALUES (
      'breckhaus-aframe', 'summit-county', 'Breckhaus Aframe', 'Breckenridge', 2700, 3, 3, ?,
      'Mt. Quandary', NULL, NULL, NULL, 1, 1, 'no_pets', ?, '2026-12-02'
    )`,
    [
      JSON.stringify([
        "hot_tub",
        "barrel_sauna",
        "fire_pit",
        "quandary_view",
        "dark_sky",
        "chefs_kitchen",
        "a_frame",
        "game_room",
      ]),
      PROPERTY_SOURCE,
    ],
  );

  const snapshot = ingestPublicSnapshot({ text: JSON.stringify(samples.competitors) });
  if (!snapshot.ok) throw new Error(snapshot.code);

  const discovered = await discoverMarket({
    documents: samples.documents,
    env,
    allowLive: false,
  });

  const signals = [];
  for (const competitor of samples.competitors.competitors) {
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
        bit(competitor.hot_tub),
        bit(competitor.sauna),
        competitor.pet_policy,
        competitor.rating,
        competitor.review_count,
        samples.competitors.source,
        samples.competitors.last_checked,
        samples.competitors.confidence,
        samples.competitors.note,
      ],
    );
    for (const night of competitor.nights ?? []) {
      signals.push({
        competitor_id: competitor.id,
        night: night.night,
        availability: night.availability,
        rate_cents: night.rate_cents,
        rating: competitor.rating,
        review_count: competitor.review_count,
        source: samples.competitors.source,
        last_checked: samples.competitors.last_checked,
        confidence: samples.competitors.confidence,
      });
    }
  }

  const nights = OWNER_NIGHTS.map(([night, status, asking]) => ({
    property_id: "breckhaus-aframe",
    night,
    status,
    asking_cents: asking,
    source: "sample-owner-export",
  }));

  const events = discovered.events.map((event) => ({
    ...event,
    id: `${event.starts_on}:${event.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`,
  }));

  const normalized = await normalizeRecords({
    input: { fields: discovered.fields, events, nights, signals },
    env,
    allowLive: false,
  });

  for (const record of normalized.records) {
    if (record.entity === "market_setup") {
      await store.run(
        `INSERT INTO setup_fields (
          id, market_id, field_key, value_json, source, last_checked, confidence, provider, mode
        ) VALUES (?, 'summit-county', ?, ?, ?, ?, ?, 'gemini', ?)`,
        [
          `summit-county:${record.id}`,
          record.id,
          JSON.stringify(record.fields.value),
          record.fields.source,
          record.fields.last_checked,
          record.fields.confidence,
          normalized.mode,
        ],
      );
    } else if (record.entity === "event") {
      await store.run(
        `INSERT INTO events (id, market_id, name, starts_on, ends_on, detail, source, last_checked, confidence)
         VALUES (?, 'summit-county', ?, ?, ?, ?, ?, ?, ?)`,
        [
          record.id,
          record.fields.name,
          record.fields.starts_on,
          record.fields.ends_on,
          record.fields.detail,
          record.fields.source,
          record.fields.last_checked,
          record.fields.confidence,
        ],
      );
    } else if (record.entity === "calendar_night") {
      await store.run(
        `INSERT INTO nights (property_id, night, status, asking_cents, source)
         VALUES ('breckhaus-aframe', ?, ?, ?, ?)`,
        [record.fields.night ?? record.id.split(":")[1], record.fields.status, record.fields.asking_cents, record.fields.source],
      );
    } else if (record.entity === "comp_signal") {
      const [competitorId, night] = record.id.split(":");
      await store.run(
        `INSERT INTO comp_nights (competitor_id, night, availability, rate_cents, source, last_checked, confidence)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          competitorId,
          night,
          record.fields.availability,
          record.fields.rate_cents,
          record.fields.source,
          record.fields.last_checked,
          record.fields.confidence,
        ],
      );
    }
  }

  for (const connector of CONNECTORS) {
    await store.run(
      `INSERT INTO connector_slots (vendor, status, read_only, instructions) VALUES (?, 'disconnected', 1, ?)`,
      [connector.vendor, connector.instructions],
    );
  }

  return { seeded: true, discovery: discovered.mode, normalization: normalized.mode };
}
