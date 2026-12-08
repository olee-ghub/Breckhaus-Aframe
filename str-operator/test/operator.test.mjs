import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { handle } from "../src/app.js";
import { applySchema, openSqlite } from "../src/db.js";
import { discoverMarket, parseDocument } from "../src/engine/discover.js";
import { feedbackStatus, recordFeedback } from "../src/engine/feedback.js";
import { buildWeeklyPlan } from "../src/engine/plan.js";
import { presentCompetitors, scoreParts } from "../src/engine/similarity.js";
import { ingestPublicSnapshot } from "../src/engine/snapshots.js";
import { samples as bundledSamples } from "../src/generated/samples.js";
import { loadSamplesFromDisk } from "../src/load-samples.js";
import { DISCOVERY_PROMPT, NORMALIZE_PROMPT, REASONING_PROMPT, callProvider } from "../src/models/providers.js";
import { SCHEMA_SQL } from "../src/schema.js";
import { redact } from "../src/secrets.js";
import { seed } from "../src/seed.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const samples = loadSamplesFromDisk();

async function app() {
  const store = openSqlite();
  await applySchema(store);
  await seed(store, samples, {});
  return {
    store,
    async get(path, env = {}, fetchImpl) {
      return handle(new Request(`http://127.0.0.1${path}`), { store, env, fetchImpl });
    },
    async post(path, body, env = {}, fetchImpl) {
      return handle(new Request(`http://127.0.0.1${path}`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(body),
      }), { store, env, fetchImpl });
    },
  };
}

test("worker sample bundle matches the files on disk", () => {
  assert.deepEqual(bundledSamples, samples);
});

test("schema file matches the embedded statements", () => {
  const file = readFileSync(join(root, "migrations/0001_init.sql"), "utf8");
  assert.equal(file.trim(), SCHEMA_SQL.trim());
});

test("sample documents become setup fields with source, date, and confidence", async () => {
  const found = samples.documents.flatMap((document) => parseDocument(document.text).fields);
  assert.ok(found.length >= 6);
  for (const field of found) {
    assert.ok(field.source.startsWith("http"));
    assert.match(field.last_checked, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(field.confidence);
  }
  const tax = found.find((field) => field.field_key === "tax_rules");
  assert.equal(/\d+(\.\d+)?%/.test(tax.value), false);
  const discovered = await discoverMarket({ documents: samples.documents, env: {}, allowLive: true });
  assert.equal(discovered.mode, "stub");
  assert.equal(discovered.provider, "gemini");
});

test("prompts stay in code and name their jobs", () => {
  assert.match(REASONING_PROMPT, /one move per slow date/i);
  assert.match(NORMALIZE_PROMPT, /Do not fetch listing sites/);
  assert.match(DISCOVERY_PROMPT, /source, last_checked, and confidence/);
});

test("listing platforms and private URLs are refused without a fetch", () => {
  assert.equal(ingestPublicSnapshot({ url: "https://www.airbnb.com/rooms/1", text: "rate 10" }).code, "listing_platform_fetch_disabled");
  assert.equal(ingestPublicSnapshot({ url: "https://www.vrbo.com/1", text: "x" }).code, "listing_platform_fetch_disabled");
  assert.equal(ingestPublicSnapshot({ url: "https://www.booking.com/hotel/1", text: "x" }).code, "listing_platform_fetch_disabled");
  assert.equal(ingestPublicSnapshot({ url: "https://example.com/inbox/1", text: "x" }).code, "private_data_refused");
  assert.equal(ingestPublicSnapshot({ text: "" }).code, "snapshot_required");
  const source = readFileSync(join(root, "src/engine/snapshots.js"), "utf8");
  assert.equal(source.includes("fetch("), false);
  const slots = readFileSync(join(root, "src/connectors/slots.js"), "utf8");
  assert.equal(slots.includes("fetch("), false);
  const hospitable = readFileSync(join(root, "src/connectors/hospitable.js"), "utf8");
  assert.match(hospitable, /method: "GET"/);
  assert.equal(/method:\s*"(POST|PUT|PATCH|DELETE)"/.test(hospitable), false);
});

test("blank year and elevation are not scored, and a pet mismatch ranks lower", () => {
  const subject = {
    town: "Breckenridge",
    sqft: 2700,
    bedrooms: 3,
    bathrooms: 3,
    amenities: ["hot_tub", "barrel_sauna"],
    view_label: "Mt. Quandary",
    elevation_ft: null,
    year_built: null,
    year_renovated: null,
    hot_tub: 1,
    sauna: 1,
    pet_policy: "no_pets",
  };
  const twin = {
    ...subject,
    id: "twin",
    name: "Twin",
    distance_miles: 1,
    elevation_ft: 10000,
    year_renovated: 2019,
  };
  const pets = { ...twin, id: "pets", name: "Pets", pet_policy: "pets_allowed" };
  const parts = scoreParts(subject, twin);
  assert.equal(parts.find((part) => part.key === "year").score, null);
  assert.match(parts.find((part) => part.key === "view_elevation").reason, /Elevation is blank/);
  const ranked = presentCompetitors(subject, [twin, pets]);
  assert.equal(ranked[0].id, "twin");
  assert.ok(ranked.find((row) => row.id === "pets").similarity < ranked[0].similarity);

  const measured = {
    ...subject,
    elevation_ft: 10000,
    year_renovated: 2018,
  };
  const near = { ...twin, id: "near", name: "Near", elevation_ft: 10100, year_renovated: 2019 };
  const far = { ...twin, id: "far", name: "Far", elevation_ft: 12000, year_built: 1970, year_renovated: null };
  const again = presentCompetitors(measured, [far, near]);
  assert.equal(again[0].id, "near");
  assert.ok(again[0].parts.find((part) => part.key === "year").score > again[1].parts.find((part) => part.key === "year").score);
});

test("the seeded week has one move and one unpublishable draft per slow date", async () => {
  const client = await app();
  const response = await client.get("/api/week");
  const plan = await response.json();
  assert.equal(plan.provider, "cursor");
  assert.equal(plan.mode, "stub");
  assert.equal(plan.publish_allowed, false);
  assert.equal(plan.price_changes_allowed, false);
  assert.equal(plan.price_labs.connected, false);
  assert.deepEqual(plan.price_labs.comps, []);
  const open = ["2026-12-16", "2026-12-17", "2026-12-19", "2026-12-20"];
  assert.deepEqual(plan.items.map((item) => item.date).sort(), open);
  const byDate = Object.fromEntries(plan.items.map((item) => [item.date, item]));
  assert.equal(byDate["2026-12-16"].signal, "undercutting");
  assert.equal(byDate["2026-12-17"].signal, "sold_out");
  assert.equal(byDate["2026-12-19"].signal, "undercutting");
  assert.equal(byDate["2026-12-20"].signal, "shared_slow_date");
  for (const item of plan.items) {
    assert.equal(item.instagram.publish_allowed, false);
    assert.equal(item.instagram.status, "draft");
    assert.match(item.instagram.caption, /https:\/\/breckhausaframe.com/);
    assert.ok(item.instagram.hashtags.length <= 8);
    assert.match(item.instagram.post_at, /-07:00$/);
  }
  assert.equal(byDate["2026-12-16"].instagram.theme_id, "remote_work");
  assert.equal(byDate["2026-12-17"].instagram.theme_id, "ullr");
  assert.match(byDate["2026-12-17"].instagram.post_reason, /Ullr/);
  assert.equal(byDate["2026-12-20"].instagram.theme_id, "snow_drought_alternatives");
  const page = await (await client.get("/week")).text();
  assert.match(page, /does not publish/);
  assert.equal(/<button[^>]*>[^<]*publish/i.test(page), false);
  assert.equal(page.includes("auto-publish"), false);
});

test("owner override changes the shown order and the comparison", async () => {
  const client = await app();
  const beforePayload = await (await client.get("/api/competitors")).json();
  const before = beforePayload.competitors;
  assert.equal(beforePayload.curation.samples, 7);
  assert.ok(before.length >= 5 && before.length <= 10);
  const leader = before.find((row) => row.score_rank === 1);
  assert.equal(leader.closest, true);
  const distant = before[before.length - 1];
  assert.equal(distant.closest, false);
  const saved = await client.post(`/competitors/${distant.id}`, {
    rank_override: "1",
    included: "1",
    closest_override: "1",
  });
  assert.equal(saved.status, 303);
  const after = (await (await client.get("/api/competitors")).json()).competitors;
  assert.equal(after[0].id, distant.id);
  assert.equal(after[0].display_rank, 1);
  assert.equal(after[0].closest, true);
  assert.ok(after[0].score_rank > 1);

  const unflagged = await client.post(`/competitors/${leader.id}`, {
    included: "1",
    closest_override: "0",
  });
  assert.equal(unflagged.status, 303);
  const plan = await (await client.get("/api/week")).json();
  const sixteenth = plan.items.find((item) => item.date === "2026-12-16");
  assert.equal(sixteenth.comps.some((comp) => comp.name === leader.name), false);
});

test("secrets are reported as present or absent and never echoed", async () => {
  const secret = "sk-test-should-not-leak-123456";
  const client = await app();
  const response = await client.get("/api/status", { HOSPITABLE_API_KEY: secret, PRICELABS_API_KEY: "   " });
  const body = await response.text();
  assert.equal(body.includes(secret), false);
  const status = JSON.parse(body);
  assert.equal(status.secrets.find((item) => item.name === "HOSPITABLE_API_KEY").configured, true);
  assert.equal(status.secrets.find((item) => item.name === "PRICELABS_API_KEY").configured, false);
  assert.equal(status.secrets.length, 2);
  assert.equal(status.secrets.some((item) => item.name === "GROKBOT_API_KEY"), false);
  assert.equal(status.secrets.some((item) => item.name === "TOUCHSTAY_API_KEY"), false);
  assert.equal(status.secrets.some((item) => item.name === "GEMINI_API_KEY"), false);
  assert.equal(status.secrets.some((item) => item.name === "STR_CURSOR_API_KEY"), false);
  assert.equal(status.secrets.some((item) => item.name === "ANTHROPIC_API_KEY"), false);
  assert.equal(status.secrets.some((item) => item.name === "OPENAI_API_KEY"), false);
  assert.equal(Object.hasOwn(status.secrets[0], "value"), false);
  assert.equal(redact({ HOSPITABLE_API_KEY: secret }, `header ${secret}`), "header [redacted]");
});

test("a live model call happens only when a secret exists and live use is allowed", async () => {
  let calls = 0;
  const fetchImpl = async (url, options) => {
    calls += 1;
    assert.equal(String(url).includes("sk-live-test-987654"), false);
    assert.equal(options.headers.authorization, "Bearer sk-live-test-987654");
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ moves: [] }) } }],
    }), { status: 200 });
  };
  const skipped = await callProvider({
    env: {},
    provider: "cursor",
    prompt: REASONING_PROMPT,
    fetchImpl,
    allowLive: true,
  });
  assert.equal(skipped.mode, "stub");
  assert.equal(calls, 0);
  const called = await callProvider({
    env: { STR_CURSOR_API_KEY: "sk-live-test-987654" },
    provider: "cursor",
    prompt: REASONING_PROMPT,
    fetchImpl,
    allowLive: true,
  });
  assert.equal(called.mode, "live");
  assert.equal(calls, 1);
  const held = await callProvider({
    env: { STR_CURSOR_API_KEY: "sk-live-test-987654" },
    provider: "cursor",
    prompt: REASONING_PROMPT,
    fetchImpl,
    allowLive: false,
  });
  assert.equal(held.mode, "stub");
  assert.equal(calls, 1);
});

test("invented model rates are rejected and the deterministic move stays", async () => {
  const client = await app();
  const workspace = await (await client.get("/api/week")).json();
  const fetchImpl = async () => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify({
      moves: workspace.items.map((item) => ({ date: item.date, signal: item.signal, move: "Drop the rate to $1 tonight." })),
    }) } }],
  }));
  const { buildDeterministicPlan } = await import("../src/engine/plan.js");
  void buildDeterministicPlan;
  const store = client.store;
  const { loadWorkspace } = await import("../src/store.js");
  const state = await loadWorkspace(store);
  const plan = await buildWeeklyPlan({
    week: ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"],
    nights: state.nights,
    competitors: state.competitors,
    events: state.events,
    env: { STR_CURSOR_API_KEY: "sk-live-test-987654" },
    fetchImpl,
    allowLive: true,
  });
  assert.equal(plan.mode, "live_rejected");
  assert.equal(plan.items.some((item) => item.move.includes("$1")), false);
});

test("feedback is stubbed and does not write a row", async () => {
  const client = await app();
  assert.equal(feedbackStatus().built, false);
  assert.throws(() => recordFeedback(), /feedback_stub/);
  const response = await client.post("/api/feedback", {});
  assert.equal(response.status, 501);
  const row = await client.store.get("SELECT COUNT(*) AS n FROM feedback_log");
  assert.equal(row.n, 0);
});

test("the owner can add a competitor and cannot pass 10", async () => {
  const client = await app();
  const added = await client.post("/competitors", {
    name: "Sample Owner Cabin",
    town: "Breckenridge",
    sqft: "2400",
    distance_miles: "1.5",
    bedrooms: "3",
    bathrooms: "3",
    amenities: "hot tub, sauna",
    view_label: "Mt. Quandary",
    elevation_ft: "9800",
    year_built: "1995",
    year_renovated: "2020",
    hot_tub: "1",
    sauna: "1",
    pet_policy: "no_pets",
    rating: "4.7",
    review_count: "12",
    night: "2026-12-16",
    availability: "open",
    rate: "350.50",
  });
  assert.equal(added.status, 303);
  const rows = (await (await client.get("/api/competitors")).json()).competitors;
  const created = rows.find((row) => row.name === "Sample Owner Cabin");
  assert.ok(created);
  assert.equal(created.signal_source, "owner-entered");
  assert.equal(created.elevation_ft, 9800);
  assert.equal(created.year_renovated, 2020);
  for (let index = rows.length; index < 10; index += 1) {
    const response = await client.post("/competitors", {
      name: `Extra ${index}`,
      town: "Frisco",
      pet_policy: "no_pets",
    });
    assert.equal(response.status, 303);
  }
  const blocked = await client.post("/competitors", { name: "Eleventh", town: "Dillon", pet_policy: "no_pets" });
  assert.equal(blocked.status, 303);
  assert.match(decodeURIComponent(blocked.headers.get("location")), /already has 10/);
  const count = await client.store.get("SELECT COUNT(*) AS n FROM competitors");
  assert.equal(count.n, 10);
});

test("setup and connectors render on the phone-width document", async () => {
  const client = await app();
  const setup = await (await client.get("/setup")).text();
  assert.match(setup, /needs_review/);
  assert.match(setup, /viewport/);
  const connectors = await (await client.get("/connectors")).text();
  assert.match(connectors, /hospitable/);
  assert.match(connectors, /pricelabs/);
  assert.match(connectors, /touchstay/);
  assert.match(connectors, /Hospitable can pull your calendar read-only/);
  assert.match(connectors, /PriceLabs and Touchstay stay empty/);
  assert.match(connectors, /Sync calendar/);
});

test("hospitable calendar sync is read-only and updates owner nights", async () => {
  const secret = "hosp-test-token-should-not-leak";
  const client = await app();
  let calls = 0;
  const fetchImpl = async (url, options) => {
    calls += 1;
    assert.equal(options.method, "GET");
    assert.equal(options.headers.authorization, `Bearer ${secret}`);
    assert.match(String(url), /public\.api\.hospitable\.com\/v2\/properties\/01932fb5-2252-45bd-af66-6bf5baa6fb1c\/calendar/);
    assert.match(String(url), /start_date=2026-12-14/);
    assert.match(String(url), /end_date=2026-12-20/);
    assert.equal(String(url).includes(secret), false);
    return new Response(JSON.stringify({
      data: {
        days: [
          { date: "2026-12-14", status: { available: false, reason: "BOOKED" } },
          { date: "2026-12-15", status: { available: false, reason: "BOOKED" } },
          { date: "2026-12-16", status: { available: true, reason: null } },
          { date: "2026-12-17", status: { available: true, reason: null } },
          { date: "2026-12-18", status: { available: false, reason: "BOOKED" } },
          { date: "2026-12-19", status: { available: false, reason: "BOOKED" } },
          { date: "2026-12-20", status: { available: true, reason: null } },
        ],
      },
    }), { status: 200 });
  };

  const skipped = await client.post("/connectors/hospitable/sync", {}, {}, fetchImpl);
  assert.equal(skipped.status, 303);
  assert.match(decodeURIComponent(skipped.headers.get("location")), /HOSPITABLE_API_KEY is not stored/);
  assert.equal(calls, 0);

  const synced = await client.post(
    "/connectors/hospitable/sync",
    {},
    { HOSPITABLE_API_KEY: secret },
    fetchImpl,
  );
  assert.equal(synced.status, 303);
  assert.match(decodeURIComponent(synced.headers.get("location")), /Pulled 7 nights/);
  assert.equal(calls, 1);

  const body = await (await client.get("/api/week")).json();
  assert.equal(body.includes?.(secret), undefined);
  const planText = JSON.stringify(body);
  assert.equal(planText.includes(secret), false);
  assert.deepEqual(body.items.map((item) => item.date).sort(), ["2026-12-16", "2026-12-17", "2026-12-20"]);
  const sixteenth = await client.store.get(
    "SELECT status, asking_cents, source FROM nights WHERE property_id = ? AND night = ?",
    ["breckhaus-aframe", "2026-12-16"],
  );
  assert.equal(sixteenth.status, "open");
  assert.equal(sixteenth.source, "hospitable-calendar");
  assert.equal(sixteenth.asking_cents, 40000);
  const nineteenth = await client.store.get(
    "SELECT status, source FROM nights WHERE property_id = ? AND night = ?",
    ["breckhaus-aframe", "2026-12-19"],
  );
  assert.equal(nineteenth.status, "booked");
  assert.equal(nineteenth.source, "hospitable-calendar");

  const { weeklyPlan } = await import("../src/store.js");
  const refreshed = await weeklyPlan(client.store, { HOSPITABLE_API_KEY: secret }, {
    allowLive: true,
    fetchImpl,
  });
  assert.equal(refreshed.hospitable.ok, true);
  assert.equal(refreshed.hospitable.live, true);
  assert.equal(refreshed.hospitable.open, 3);
  assert.equal(refreshed.hospitable.booked, 4);
  assert.equal(calls, 2);
  assert.match(refreshed.plan.pace.label, /Hospitable calendar pull/);
});

test("owner can clear samples, remove a competitor, and confirm setup fields", async () => {
  const client = await app();
  const cleared = await client.post("/competitors/clear-samples", {});
  assert.equal(cleared.status, 303);
  let payload = await (await client.get("/api/competitors")).json();
  assert.equal(payload.curation.samples, 0);
  assert.equal(payload.curation.total, 0);
  assert.equal(payload.curation.ready, false);

  for (let index = 0; index < 5; index += 1) {
    const response = await client.post("/competitors", {
      name: `Owner Cabin ${index}`,
      town: "Breckenridge",
      pet_policy: "no_pets",
      sqft: "2500",
      bedrooms: "3",
      bathrooms: "3",
      hot_tub: "1",
      sauna: "1",
    });
    assert.equal(response.status, 303);
  }
  payload = await (await client.get("/api/competitors")).json();
  assert.equal(payload.curation.owner, 5);
  assert.equal(payload.curation.samples, 0);
  assert.equal(payload.curation.ready, true);

  const victim = payload.competitors[0];
  const removed = await client.post(`/competitors/${victim.id}/remove`, {});
  assert.equal(removed.status, 303);
  payload = await (await client.get("/api/competitors")).json();
  assert.equal(payload.curation.total, 4);
  assert.equal(payload.competitors.some((row) => row.id === victim.id), false);
  assert.equal(payload.curation.ready, false);

  const setup = await (await client.get("/api/setup")).json();
  assert.ok(setup.review.needs_review.includes("licensing_rules"));
  assert.equal(setup.review.ready, false);
  const confirmed = await client.post("/setup/licensing_rules/confirm", {
    note: "Checked the town site; no fee copied.",
  });
  assert.equal(confirmed.status, 303);
  const after = await (await client.get("/api/setup")).json();
  const field = after.fields.find((item) => item.field_key === "licensing_rules");
  assert.equal(field.confidence, "owner_confirmed");
  assert.equal(field.mode, "owner_review");
  assert.match(String(field.value), /Owner spot-check note/);
  assert.equal(after.review.needs_review.includes("licensing_rules"), false);

  const competitorsPageHtml = await (await client.get("/competitors")).text();
  assert.match(competitorsPageHtml, /Clear sample competitors|Owner-curated set ready|owner-entered/);
  const setupPageHtml = await (await client.get("/setup")).text();
  assert.match(setupPageHtml, /Mark as owner-confirmed|Reconfirm spot-check/);
  assert.match(setupPageHtml, /Breckhaus profile gaps/);
  assert.match(setupPageHtml, /Mark event as owner-confirmed/);
});

test("owner can fill year and elevation and confirm events", async () => {
  const client = await app();
  const before = await (await client.get("/api/setup")).json();
  assert.ok(before.review.events_needs_review.length > 0);
  assert.equal(before.review.ready, false);

  const bad = await client.post("/setup/property", {
    elevation_ft: "9800",
    year_built: "2020",
    year_renovated: "1999",
  });
  assert.equal(bad.status, 303);
  assert.match(decodeURIComponent(bad.headers.get("location")), /cannot be earlier/);

  const saved = await client.post("/setup/property", {
    elevation_ft: "9800",
    year_built: "1995",
    year_renovated: "2020",
  });
  assert.equal(saved.status, 303);
  const property = await client.store.get("SELECT elevation_ft, year_built, year_renovated FROM properties WHERE id = ?", ["breckhaus-aframe"]);
  assert.equal(property.elevation_ft, 9800);
  assert.equal(property.year_built, 1995);
  assert.equal(property.year_renovated, 2020);

  const eventId = before.events[0].id;
  const confirmed = await client.post(`/setup/events/${encodeURIComponent(eventId)}/confirm`, {
    note: "Dates match the GoBreck calendar.",
  });
  assert.equal(confirmed.status, 303);
  const after = await (await client.get("/api/setup")).json();
  const event = after.events.find((item) => item.id === eventId);
  assert.equal(event.confidence, "owner_confirmed");
  assert.match(event.detail, /Owner spot-check note/);
  assert.equal(after.review.events_needs_review.includes(eventId), false);

  const week = await (await client.get("/week")).text();
  assert.match(week, /sample calendar/);
});

test("owner can edit a competitor, add a night signal, and export JSON", async () => {
  const client = await app();
  const before = (await (await client.get("/api/competitors")).json()).competitors;
  const sample = before.find((row) => row.signal_source !== "owner-entered");
  assert.ok(sample);

  const edited = await client.post(`/competitors/${sample.id}/edit`, {
    name: "Adopted Ridge Cabin",
    town: "Breckenridge",
    pet_policy: "no_pets",
    sqft: "2600",
    bedrooms: "3",
    bathrooms: "3",
    elevation_ft: "9900",
    year_built: "1998",
    year_renovated: "2019",
    hot_tub: "1",
    sauna: "1",
    amenities: "hot tub, sauna",
  });
  assert.equal(edited.status, 303);

  const night = await client.post(`/competitors/${sample.id}/night`, {
    night: "2026-12-16",
    availability: "open",
    rate: "410",
  });
  assert.equal(night.status, 303);

  const after = (await (await client.get("/api/competitors")).json()).competitors;
  const adopted = after.find((row) => row.id === sample.id);
  assert.equal(adopted.name, "Adopted Ridge Cabin");
  assert.equal(adopted.signal_source, "owner-entered");
  assert.equal(adopted.sample, false);

  const signal = await client.store.get(
    "SELECT availability, rate_cents, source FROM comp_nights WHERE competitor_id = ? AND night = ?",
    [sample.id, "2026-12-16"],
  );
  assert.equal(signal.availability, "open");
  assert.equal(signal.rate_cents, 41000);
  assert.equal(signal.source, "owner-entered");

  const exported = await client.get("/api/competitors/export");
  assert.equal(exported.status, 200);
  assert.match(exported.headers.get("content-disposition") || "", /str-operator-competitors\.json/);
  const payload = await exported.json();
  assert.equal(payload.property_id, "breckhaus-aframe");
  assert.ok(payload.competitors.some((row) => row.id === sample.id && row.name === "Adopted Ridge Cabin"));
  assert.ok(payload.competitors.find((row) => row.id === sample.id).nights.some((item) => item.night === "2026-12-16"));
});

test("owner can import competitor JSON and confirm all setup items", async () => {
  const client = await app();
  const exported = await (await client.get("/api/competitors/export")).json();
  const payload = {
    competitors: exported.competitors.slice(0, 5).map((row, index) => ({
      ...row,
      id: `import-${index + 1}`,
      name: `Imported Cabin ${index + 1}`,
      signal_source: "owner-entered",
      nights: [{ night: "2026-12-16", availability: "open", rate_cents: 40000 + index }],
    })),
  };

  const imported = await client.post("/competitors/import", {
    payload: JSON.stringify(payload),
    replace: "1",
  });
  assert.equal(imported.status, 303);
  const after = await (await client.get("/api/competitors")).json();
  assert.equal(after.curation.total, 5);
  assert.equal(after.curation.samples, 0);
  assert.equal(after.curation.owner, 5);
  assert.equal(after.competitors[0].name.includes("Imported Cabin"), true);

  const blocked = await client.post("/competitors/import", {
    payload: JSON.stringify({
      competitors: Array.from({ length: 6 }, (_, index) => ({
        id: `extra-${index}`,
        name: `Extra ${index}`,
        town: "Frisco",
        pet_policy: "no_pets",
      })),
    }),
  });
  assert.equal(blocked.status, 303);
  assert.match(decodeURIComponent(blocked.headers.get("location")), /pass 10 competitors/);

  const beforeSetup = await (await client.get("/api/setup")).json();
  assert.equal(beforeSetup.review.ready, false);
  const confirmed = await client.post("/setup/confirm-all", {
    note: "Batch spot-check complete.",
  });
  assert.equal(confirmed.status, 303);
  const setup = await (await client.get("/api/setup")).json();
  assert.equal(setup.review.ready, true);
  assert.equal(setup.review.needs_review.length, 0);
  assert.equal(setup.review.events_needs_review.length, 0);
  assert.match(String(setup.fields[0].value), /Owner spot-check note/);
});

test("readiness checklist and asking-rate edits", async () => {
  const client = await app();
  const starting = await (await client.get("/api/readiness")).json();
  assert.equal(starting.ready, false);
  assert.ok(starting.checklist.some((item) => item.id === "competitors" && item.ready === false));
  assert.ok(starting.checklist.some((item) => item.id === "hospitable" && item.ready === false));

  const saved = await client.post("/week/asking", {
    night: "2026-12-16",
    asking: "425.50",
  });
  assert.equal(saved.status, 303);
  const night = await client.store.get(
    "SELECT asking_cents FROM nights WHERE property_id = ? AND night = ?",
    ["breckhaus-aframe", "2026-12-16"],
  );
  assert.equal(night.asking_cents, 42550);

  const cleared = await client.post("/week/asking", {
    night: "2026-12-16",
    asking: "",
  });
  assert.equal(cleared.status, 303);
  const blank = await client.store.get(
    "SELECT asking_cents FROM nights WHERE property_id = ? AND night = ?",
    ["breckhaus-aframe", "2026-12-16"],
  );
  assert.equal(blank.asking_cents, null);

  const withKey = await (await client.get("/api/readiness", { HOSPITABLE_API_KEY: "hosp-ready-key" })).json();
  assert.equal(withKey.hospitable_key, true);
  assert.ok(withKey.checklist.find((item) => item.id === "hospitable").ready);

  const dashboard = await (await client.get("/")).text();
  assert.match(dashboard, /Readiness/);
  assert.match(dashboard, /Owner-curated competitor set/);
});
