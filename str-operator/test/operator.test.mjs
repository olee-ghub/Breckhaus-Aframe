import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { handle } from "../src/app.js";
import { applySchema, openSqlite } from "../src/db.js";
import { discoverMarket, parseDocument } from "../src/engine/discover.js";
import { feedbackStatus } from "../src/engine/feedback.js";
import { buildDeterministicPlan, buildWeeklyPlan } from "../src/engine/plan.js";
import { isValidActionDraft } from "../src/engine/actions.js";
import { evaluateNightGuardrails, evaluateWindowGuardrails } from "../src/engine/guardrails.js";
import { isValidHandoff, promoteDecisionToHandoff } from "../src/engine/handoff.js";
import { calibratedTargetCents, computeLearningPriors, computeLearningSummary } from "../src/engine/learning.js";
import {
  authorizeAskingUpdate,
  buildPriceUndercutDraft,
  isSuggestedUndercut,
  pricingGuardrails,
} from "../src/engine/pricingAuth.js";
import { roadmapStatus } from "../src/engine/roadmap.js";
import { buildGuestVettingActionDraft } from "../src/engine/vetting.js";
import { rollingDates } from "../src/engine/dates.js";
import { presentCompetitors, scoreParts } from "../src/engine/similarity.js";
import { ingestPublicSnapshot } from "../src/engine/snapshots.js";
import { readdirSync } from "node:fs";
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
  assert.equal(discovered.provider, "grok");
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
  assert.equal(plan.provider, "grok");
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
  assert.equal(status.secrets.some((item) => item.name === "XAI_API_KEY"), false);
  assert.equal(status.secrets.some((item) => item.name === "GROKBOT_API_KEY"), false);
  assert.equal(status.secrets.some((item) => item.name === "TOUCHSTAY_API_KEY"), false);
  assert.equal(status.secrets.some((item) => item.name === "GEMINI_API_KEY"), false);
  assert.equal(status.secrets.some((item) => item.name === "STR_CURSOR_API_KEY"), false);
  assert.equal(status.secrets.some((item) => item.name === "ANTHROPIC_API_KEY"), false);
  assert.equal(status.secrets.some((item) => item.name === "OPENAI_API_KEY"), false);
  assert.equal(Object.hasOwn(status.secrets[0], "value"), false);
  assert.equal(redact({ HOSPITABLE_API_KEY: secret }, `header ${secret}`), "header [redacted]");
});

test("a live model call happens only for Grok when XAI_API_KEY exists and live use is allowed", async () => {
  let calls = 0;
  const fetchImpl = async (url, options) => {
    calls += 1;
    assert.equal(String(url), "https://api.x.ai/v1/chat/completions");
    assert.equal(String(url).includes("sk-live-test-987654"), false);
    assert.equal(options.headers.authorization, "Bearer sk-live-test-987654");
    const body = JSON.parse(options.body);
    assert.equal(body.model, "grok-4.7");
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ moves: [] }) } }],
    }), { status: 200 });
  };
  const skipped = await callProvider({
    env: {},
    provider: "grok",
    prompt: REASONING_PROMPT,
    fetchImpl,
    allowLive: true,
  });
  assert.equal(skipped.mode, "stub");
  assert.equal(calls, 0);
  const called = await callProvider({
    env: { XAI_API_KEY: "sk-live-test-987654" },
    provider: "grok",
    prompt: REASONING_PROMPT,
    fetchImpl,
    allowLive: true,
  });
  assert.equal(called.mode, "live");
  assert.equal(called.provider, "grok");
  assert.equal(calls, 1);
  const held = await callProvider({
    env: { XAI_API_KEY: "sk-live-test-987654" },
    provider: "grok",
    prompt: REASONING_PROMPT,
    fetchImpl,
    allowLive: false,
  });
  assert.equal(held.mode, "stub");
  assert.equal(calls, 1);
  for (const provider of ["cursor", "grokbot", "gemini", "openai", "anthropic"]) {
    const refused = await callProvider({
      env: {
        XAI_API_KEY: "sk-live-test-987654",
        OPENAI_API_KEY: "sk-live-test-987654",
        ANTHROPIC_API_KEY: "sk-live-test-987654",
        GEMINI_API_KEY: "sk-live-test-987654",
        STR_CURSOR_API_KEY: "sk-live-test-987654",
        GROKBOT_API_KEY: "sk-live-test-987654",
      },
      provider,
      prompt: REASONING_PROMPT,
      fetchImpl,
      allowLive: true,
    });
    assert.equal(refused.mode, "stub");
    assert.equal(refused.provider, "grok");
  }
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
    env: { XAI_API_KEY: "sk-live-test-987654" },
    fetchImpl,
    allowLive: true,
  });
  assert.equal(plan.mode, "live_rejected");
  assert.equal(plan.items.some((item) => item.move.includes("$1")), false);
});

test("feedback logs owner moves and feeds the self-learning loop", async () => {
  const client = await app();
  assert.equal(feedbackStatus().built, true);
  assert.equal(feedbackStatus().status, "active");

  const bad = await client.post("/api/feedback", { action: "not_a_real_action" });
  assert.equal(bad.status, 400);

  const response = await client.post("/api/feedback", {
    night: "2026-12-16",
    action: "adjusted_rate",
    outcome: "booked",
    asking: "385",
    note: "Trimmed asking rate in PriceLabs; booked same evening.",
  });
  assert.equal(response.status, 201);
  const payload = await response.json();
  assert.equal(payload.ok, true);
  assert.equal(payload.entry.night, "2026-12-16");
  assert.equal(payload.entry.signal, "undercutting");
  assert.equal(payload.entry.asking_cents, 38500);
  assert.equal(payload.learning.counts.owner_actions, 1);
  assert.equal(payload.learning.counts.conversions, 1);
  assert.equal(payload.learning.by_signal.undercutting.booked, 1);

  const fbRow = await client.store.get("SELECT COUNT(*) AS n FROM feedback_log");
  assert.equal(fbRow.n, 1);
  const learnRow = await client.store.get("SELECT COUNT(*) AS n FROM learning_events");
  assert.equal(learnRow.n, 1);

  const htmlForm = await client.post("/feedback", {
    night: "2026-12-17",
    action: "held_rate",
    outcome: "still_open",
    note: "Kept $475 for Ullr night.",
    return_to: "/",
  });
  assert.equal(htmlForm.status, 303);
  assert.match(decodeURIComponent(htmlForm.headers.get("location")), /Logged feedback for 2026-12-17/);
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
  assert.match(connectors, /Hospitable pulls your calendar read-only/);
  assert.match(connectors, /PriceLabs pulls nearby 3BR percentiles/);
  assert.match(connectors, /Touchstay stays empty/);
  assert.match(connectors, /Sync calendar/);
  assert.match(connectors, /Sync PriceLabs comps/);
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

function samplePriceLabsPayloads() {
  const dates = [
    "2026-12-14",
    "2026-12-15",
    "2026-12-16",
    "2026-12-17",
    "2026-12-18",
    "2026-12-19",
    "2026-12-20",
  ];
  const neighborhood = {
    data: {
      "Listings Used": 350,
      "Neighborhood Data Source": "Nearby Listings",
      "Future Percentile Prices": {
        Labels: [
          "25th Percentile",
          "50th Percentile",
          "75th Percentile",
          "Median Booked Price",
          "90th Percentile",
          "N_Bookings",
        ],
        Category: {
          "3": {
            "Listings Used": 183,
            X_values: dates,
            Y_values: [
              [247, 258, 274, 326, 392, 476, 495],
              [326, 344, 379, 448, 557, 634, 695],
              [424, 440, 500, 578, 709, 829, 904],
              [412, 447, 548, 567, 650, 665, 703],
              [557, 588, 618, 759, 899, 1033, 1150],
              [59, 57, 62, 83, 98, 117, 116],
            ],
          },
        },
      },
      "Future Occ/New/Canc": {
        Labels: ["Occupancy", "New Bookings", "Canceled Bookings", "Occupancy_LY", "Occupancy_STLY"],
        Category: {
          "3": {
            "Listings Used": 183,
            X_values: dates,
            Y_values: [
              [[33.5, 32.4, 35.2, 46.9, 56.6, 68.8, 68.6]],
              [[3.4, 2.8, 2.8, 3.4, 3.5, 5.3, 5.9]],
              [[1.7, 1.7, 2.3, 2.8, 2.3, 1.2, 2.4]],
              [[53.2, 54.1, 61.0, 69.8, 76.5, 77.4, 76.9]],
              [[46.8, 46.7, 52.8, 60.3, 68.2, 68.4, 69.2]],
            ],
          },
        },
      },
    },
  };
  const listingPrices = [
    {
      id: "1419246",
      pms: "smartbnb",
      data: [
        { date: "2026-12-14", price: 525, user_price: 525, demand_desc: "Normal" },
        { date: "2026-12-15", price: 530, user_price: 530, demand_desc: "Normal" },
        { date: "2026-12-16", price: 545, user_price: 545, demand_desc: "Normal" },
        { date: "2026-12-17", price: 610, user_price: 610, demand_desc: "High" },
        { date: "2026-12-18", price: 720, user_price: 720, demand_desc: "High" },
        { date: "2026-12-19", price: 890, user_price: 890, demand_desc: "Peak" },
        { date: "2026-12-20", price: 910, user_price: 910, demand_desc: "Peak" },
      ],
    },
  ];
  return { neighborhood, listingPrices };
}

test("pricelabs live comps sync is read-only, persists benchmarks, and never leaks the key", async () => {
  const secret = "pl-test-key-must-never-leak-999";
  const client = await app();
  const { neighborhood, listingPrices } = samplePriceLabsPayloads();
  let calls = 0;

  const fetchImpl = async (url, options) => {
    calls += 1;
    const target = String(url);
    assert.equal(target.includes(secret), false);
    assert.equal(options.headers["X-API-Key"], secret);
    if (target.includes("/v1/neighborhood_data")) {
      assert.equal(options.method, "GET");
      assert.match(target, /listing_id=1419246/);
      assert.match(target, /pms=smartbnb/);
      return new Response(JSON.stringify(neighborhood), { status: 200 });
    }
    if (target.includes("/v1/listing_prices")) {
      assert.equal(options.method, "POST");
      return new Response(JSON.stringify(listingPrices), { status: 200 });
    }
    throw new Error(`Unexpected PriceLabs URL: ${target}`);
  };

  // Without key: no upstream call
  const missing = await client.post("/connectors/pricelabs/sync?format=json", {}, {}, fetchImpl);
  assert.equal(missing.status, 503);
  assert.equal(calls, 0);

  // With key: pulls neighborhood + listing prices read-only
  const synced = await client.post(
    "/connectors/pricelabs/sync?format=json",
    {},
    { PRICELABS_API_KEY: secret },
    fetchImpl,
  );
  assert.equal(synced.status, 200);
  const syncedJson = await synced.json();
  assert.equal(syncedJson.ok, true);
  assert.equal(syncedJson.read_only, true);
  assert.equal(syncedJson.written, 7);
  assert.equal(syncedJson.listings_used, 183);
  assert.equal(calls, 2);

  // Verify weekly plan, readiness, summary, and dashboard HTML all integrate live PriceLabs comps cleanly
  const weekPlan = await (await client.get("/api/week", { PRICELABS_API_KEY: secret })).json();
  assert.equal(weekPlan.price_changes_allowed, false);
  assert.equal(weekPlan.price_labs.connected, true);
  assert.equal(weekPlan.price_labs.listings_used, 183);
  assert.equal(weekPlan.price_labs.comps.length, 7);
  const dec16 = weekPlan.items.find((item) => item.date === "2026-12-16");
  assert.equal(dec16.pricelabs.p50_cents, 37900);
  assert.equal(dec16.pricelabs.median_booked_cents, 54800);
  assert.equal(dec16.pricelabs.rec_price_cents, 54500);
  assert.equal(dec16.pricelabs.occupancy_pct, 35.2);
  assert.equal(dec16.pricelabs.delta_vs_p50_cents, 2100);
  assert.match(dec16.why, /PriceLabs 3BR comps/);
  assert.equal(JSON.stringify(weekPlan).includes(secret), false);

  const readiness = await (await client.get("/api/readiness", { PRICELABS_API_KEY: secret })).json();
  assert.equal(readiness.pricelabs_key, true);
  assert.equal(readiness.pricelabs_synced_nights, 7);
  assert.equal(readiness.checklist.find((item) => item.id === "pricelabs").ready, true);

  const dashboardHtml = await (await client.get("/", { PRICELABS_API_KEY: secret })).text();
  assert.equal(dashboardHtml.includes(secret), false);
  assert.match(dashboardHtml, /One-pager brief/);
  assert.match(dashboardHtml, /183 nearby 3BR listings/);
  assert.match(dashboardHtml, /\$379/);
  assert.match(dashboardHtml, /\$548/);
  assert.match(dashboardHtml, /35%/);
});

test("self-learning loop tracks hospitable sync transitions and calibrates pricing against pricelabs", async () => {
  const hospKey = "hosp-learn-secret-111";
  const plKey = "pl-learn-secret-222";
  const env = { HOSPITABLE_API_KEY: hospKey, PRICELABS_API_KEY: plKey };
  const client = await app();
  const { neighborhood, listingPrices } = samplePriceLabsPayloads();

  let hospPass = 0;
  const fetchImpl = async (url) => {
    const target = String(url);
    if (target.includes("/v1/neighborhood_data")) {
      return new Response(JSON.stringify(neighborhood), { status: 200 });
    }
    if (target.includes("/v1/listing_prices")) {
      return new Response(JSON.stringify(listingPrices), { status: 200 });
    }
    if (target.includes("public.api.hospitable.com")) {
      hospPass += 1;
      if (hospPass === 1) {
        // Pull 1: Dec 16, 17, 19, 20 open; Dec 14, 15, 18 booked
        return new Response(JSON.stringify({
          data: {
            days: [
              { date: "2026-12-14", status: { available: false, reason: "BOOKED" } },
              { date: "2026-12-15", status: { available: false, reason: "BOOKED" } },
              { date: "2026-12-16", status: { available: true, reason: null } },
              { date: "2026-12-17", status: { available: true, reason: null } },
              { date: "2026-12-18", status: { available: false, reason: "BOOKED" } },
              { date: "2026-12-19", status: { available: true, reason: null } },
              { date: "2026-12-20", status: { available: true, reason: null } },
            ],
          },
        }), { status: 200 });
      }
      // Pull 2: Dec 19 converts open -> booked (at $525 vs $634 P50 = -$109), Dec 17 converts open -> booked, Dec 16 & 20 stall open
      return new Response(JSON.stringify({
        data: {
          days: [
            { date: "2026-12-14", status: { available: false, reason: "BOOKED" } },
            { date: "2026-12-15", status: { available: false, reason: "BOOKED" } },
            { date: "2026-12-16", status: { available: true, reason: null } },
            { date: "2026-12-17", status: { available: false, reason: "BOOKED" } },
            { date: "2026-12-18", status: { available: false, reason: "BOOKED" } },
            { date: "2026-12-19", status: { available: false, reason: "BOOKED" } },
            { date: "2026-12-20", status: { available: true, reason: null } },
          ],
        },
      }), { status: 200 });
    }
    throw new Error(`Unexpected URL: ${target}`);
  };

  // Sync PriceLabs first so Hospitable transitions capture P50 benchmarks
  await client.post("/connectors/pricelabs/sync?format=json", {}, env, fetchImpl);
  // First Hospitable sync establishes live calendar baseline
  const sync1 = await (await client.post("/connectors/hospitable/sync?format=json", {}, env, fetchImpl)).json();
  assert.equal(sync1.ok, true);
  assert.equal(sync1.open, 4);
  assert.equal(sync1.booked, 3);

  // Second Hospitable sync captures 2 open->booked conversions (Dec 17 sold_out, Dec 19 undercutting) and 2 stalled opens (Dec 16, Dec 20)
  const sync2 = await (await client.post("/connectors/hospitable/sync?format=json", {}, env, fetchImpl)).json();
  assert.equal(sync2.ok, true);
  assert.equal(sync2.learning.converted, 2);
  assert.equal(sync2.learning.stalled, 2);

  const learning = await (await client.get("/api/learning", env)).json();
  assert.equal(learning.maturity, "active");
  assert.equal(learning.counts.hospitable_syncs, 2);
  assert.equal(learning.counts.conversions, 2);
  assert.equal(learning.counts.stalled_open, 2);
  assert.equal(learning.conversion_rate_pct, 50);
  assert.equal(learning.by_signal.sold_out.booked, 1);
  assert.equal(learning.by_signal.sold_out.hit_rate_pct, 100);
  assert.equal(learning.by_signal.undercutting.booked, 1);
  assert.equal(learning.by_signal.undercutting.still_open, 1);
  assert.equal(learning.by_signal.undercutting.hit_rate_pct, 50);
  assert.ok(learning.pricing_calibration.avg_booked_vs_p50_cents != null);
  assert.ok(learning.comp_accuracy.length > 0);
  assert.ok(learning.curation_insights.length > 0);

  // Verify learned signal notes flow back into the weekly plan & one-pager summary
  const summary = await (await client.get("/api/summary", env)).json();
  assert.equal(summary.calendar_live, true);
  assert.equal(summary.pricelabs.connected, true);
  assert.equal(summary.learning.maturity, "active");
  assert.equal(summary.top_moves.length, 2);
  const dec16Move = summary.top_moves.find((item) => item.date === "2026-12-16");
  assert.match(dec16Move.learned_note, /Learned \(undercutting\): 1\/2 converted \(50%\)/);

  const onePagerHtml = await (await client.get("/", env)).text();
  assert.equal(onePagerHtml.includes(hospKey), false);
  assert.equal(onePagerHtml.includes(plKey), false);
  assert.match(onePagerHtml, /50% conv/);
  assert.match(onePagerHtml, /Self-learning brief/);
  assert.match(onePagerHtml, /PriceLabs live comps/);
  assert.match(onePagerHtml, /open → booked/);
  assert.match(onePagerHtml, /Readiness/);
});

test("compliant guest vetting template has zero pushback flags and linter flags risky drafts without storing PII", async () => {
  const client = await app();
  const guide = await (await client.get("/api/vetting")).json();
  assert.equal(guide.send_allowed, false);
  assert.equal(guide.stores_guest_pii, false);
  assert.equal(guide.standard_questions.length, 4);
  assert.equal(guide.template_check.compliant, true);
  assert.deepEqual(guide.template_check.flags, []);
  assert.match(guide.template, /purpose of your trip/i);
  assert.match(guide.template, /headcount/i);
  assert.match(guide.template, /house rules/i);

  // Flag LinkedIn, ID, off-platform direct booking, deposit, rental agreement, and profiling
  const riskyRes = await client.post("/api/vetting/check", {
    text: "Since you have zero reviews, send me your LinkedIn and government ID, sign a rental agreement, pay a security deposit, or book direct at breckhausaframe.com.",
  });
  assert.equal(riskyRes.status, 200);
  const risky = await riskyRes.json();
  assert.equal(risky.compliant, false);
  assert.equal(risky.risk_level, "high");
  assert.equal(risky.stores_guest_pii, false);
  const codes = risky.flags.map((flag) => flag.code);
  assert.ok(codes.includes("personal_data_solicitation"));
  assert.ok(codes.includes("off_platform_steering"));
  assert.ok(codes.includes("off_platform_deposit"));
  assert.ok(codes.includes("rental_agreement_risk"));
  assert.ok(codes.includes("protected_characteristic_risk"));

  // Safe booking-tied message passes with 0 flags
  const cleanRes = await client.post("/api/vetting/check", {
    text: "Thanks for your inquiry! Could you share the purpose of your trip, total overnight headcount, whether any visitors will stop by, and confirm everyone agrees to our house rules?",
  });
  const clean = await cleanRes.json();
  assert.equal(clean.compliant, true);
  assert.deepEqual(clean.flags, []);

  // HTML page + stateless check form work and do not write PII to any DB table
  const pageHtml = await (await client.get("/vetting")).text();
  assert.match(pageHtml, /Compliant guest vetting/);
  assert.match(pageHtml, /Never ask on Airbnb/);
  const checkedPage = await (await client.post("/vetting/check", {
    text: "Please share your LinkedIn profile and driver's license.",
  })).text();
  assert.match(checkedPage, /Personal data or background-check solicitation/);
  const fbCount = await client.store.get("SELECT COUNT(*) AS n FROM feedback_log");
  assert.equal(fbCount.n, 0);
  const learnCount = await client.store.get("SELECT COUNT(*) AS n FROM learning_events");
  assert.equal(learnCount.n, 0);
});

test("all modules under src/engine stay strictly pure (no DB, SQL, connectors, or node:* imports)", () => {
  const engineDir = join(root, "src/engine");
  const files = readdirSync(engineDir).filter((file) => file.endsWith(".js"));
  assert.ok(files.length >= 10);
  for (const file of files) {
    const source = readFileSync(join(engineDir, file), "utf8");
    assert.equal(/from\s+["']node:/.test(source), false, `${file} must not import node:*`);
    assert.equal(/from\s+["']\.\.\/(db|store|repo|connectors)\b/.test(source), false, `${file} must not import db/store/repo/connectors`);
    assert.equal(/\b(SELECT|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b/.test(source), false, `${file} must not embed SQL`);
    assert.equal(/\bstore\.(run|all|get)\(/.test(source), false, `${file} must not call store methods`);
  }
});

test("shared Action Draft contract, /api/actions, decisions, and rolling date windows", async () => {
  const client = await app();
  const res = await client.get("/api/actions");
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.property_id, "breckhaus-aframe");
  assert.ok(body.actions.length >= 3);
  for (const draft of body.actions) {
    assert.equal(isValidActionDraft(draft), true);
    assert.equal(draft.status, "pending");
    assert.equal(draft.decided_by, null);
    assert.equal(draft.guardrails.auto_execute, false);
    assert.equal(draft.guardrails.send_allowed, false);
    assert.equal(draft.guardrails.price_changes_allowed, false);
  }

  const target = body.actions[0];
  const decideRes = await client.post(`/api/actions/${encodeURIComponent(target.id)}/decide`, {
    status: "approved",
    decided_by: "kristine",
    note: "Approved trimming ask in PriceLabs.",
  });
  assert.equal(decideRes.status, 200);
  const decided = await decideRes.json();
  assert.equal(decided.ok, true);
  assert.equal(isValidActionDraft(decided.action_draft), true);
  assert.equal(decided.action_draft.id, target.id);
  // Phase 1: Approve writes an owning-bot handoff (status becomes handoff_written).
  assert.equal(decided.action_draft.status, "handoff_written");
  assert.equal(decided.action_draft.decided_by, "kristine");
  assert.equal(isValidHandoff(decided.handoff), true);
  assert.equal(decided.handoff.owning_bot, decided.action_draft.owner_bot);
  assert.equal(decided.handoff.auto_execute, false);
  assert.equal(decided.learning.counts.decided_drafts, 1);
  assert.equal(decided.learning.counts.approved_drafts, 1);

  // Subsequent GET /api/actions hydrates the persisted decision onto the draft.
  const after = await (await client.get("/api/actions")).json();
  const hydrated = after.actions.find((draft) => draft.id === target.id);
  assert.equal(hydrated.status, "handoff_written");
  assert.equal(hydrated.decided_by, "kristine");
  assert.ok(Array.isArray(after.approval_queue));
  assert.equal(after.approval_queue.some((draft) => draft.id === target.id), false);

  // Rolling date ranges work without relying on the December sample week.
  const rolled = rollingDates({ start: "2027-01-10", days: 5 });
  assert.deepEqual(rolled, ["2027-01-10", "2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14"]);
  const customWeek = await (await client.get("/api/week?start=2027-01-10&days=5")).json();
  assert.equal(customWeek.week_start, "2027-01-10");
  assert.equal(customWeek.week_end, "2027-01-14");
});

test("self-recursive priors adjust ranking, calibrate pricing targets, and link Hospitable outcomes to decided drafts", async () => {
  // 1) Pure recursion unit test: repeatedly dismissed undercutting vs. approved/stalling sold_out
  const learning = computeLearningSummary({
    learningEvents: [
      { id: "e1", night: "2026-12-10", event_type: "action_decision", status: "dismissed", decided_by: "oliver", signal: "undercutting", asking_cents: 41000, pricelabs_p50_cents: 40000, outcome: "booked" },
      { id: "e2", night: "2026-12-11", event_type: "action_decision", status: "dismissed", decided_by: "oliver", signal: "undercutting", asking_cents: 42000, pricelabs_p50_cents: 40000, outcome: "booked" },
      { id: "e3", night: "2026-12-12", event_type: "action_decision", status: "approved", decided_by: "kristine", signal: "sold_out", asking_cents: 45000, pricelabs_p50_cents: 42000, outcome: "still_open" },
      { id: "e4", night: "2026-12-13", event_type: "action_decision", status: "approved", decided_by: "oliver", signal: "sold_out", asking_cents: 46000, pricelabs_p50_cents: 42000, outcome: "still_open" },
      { id: "e5", night: "2026-12-14", event_type: "booking_conversion", status: "approved", decided_by: "oliver", signal: "sold_out", asking_cents: 40500, pricelabs_p50_cents: 40000, outcome: "booked" },
    ],
  });
  const priors = computeLearningPriors(learning);
  assert.ok(priors.signal_priors.undercutting.rank_boost < 0, "Repeatedly dismissed + high-hit undercutting should dampen");
  assert.ok(priors.signal_priors.sold_out.rank_boost > 0, "Approved stalling sold_out should boost");
  assert.ok(priors.signal_priors.undercutting.rank_boost >= -0.6 && priors.signal_priors.sold_out.rank_boost <= 1.0);

  const plNight = { p25_cents: 35000, p50_cents: 40000, p75_cents: 50000, p90_cents: 60000 };
  const target = calibratedTargetCents(plNight, priors);
  assert.ok(target != null && target >= plNight.p25_cents && target <= plNight.p90_cents);

  const plan = buildDeterministicPlan({
    propertyId: "breckhaus-aframe",
    week: ["2027-02-01", "2027-02-02"],
    nights: [
      { night: "2027-02-01", status: "open", asking_cents: 45000, source: "owner" },
      { night: "2027-02-02", status: "open", asking_cents: 45000, source: "owner" },
    ],
    competitors: [
      {
        id: "comp-1",
        name: "Closest A-Frame",
        included: 1,
        closest: true,
        similarity: 0.92,
        nights: [
          { night: "2027-02-01", availability: "open", rate_cents: 40000, source: "owner" },
          { night: "2027-02-02", availability: "sold_out", rate_cents: null, source: "owner" },
        ],
      },
    ],
    events: [],
    priceLabs: {
      connected: true,
      live: true,
      by_night: {
        "2027-02-01": { night: "2027-02-01", ...plNight },
        "2027-02-02": { night: "2027-02-02", ...plNight },
      },
      message: "PriceLabs live",
    },
    learning,
  });

  // sold_out (2 + 1.0 = 3.0) outranks dampened undercutting (3 - 0.6 = 2.4)!
  assert.equal(plan.items[0].date, "2027-02-02");
  assert.equal(plan.items[0].signal, "sold_out");
  assert.ok(plan.items[0].effective_score > plan.items[1].effective_score);
  assert.equal(plan.items[1].calibrated_target_cents, target);
  assert.match(plan.items[1].move, /learned clearing target/i);

  // 2) End-to-end DB recursion: approving a draft links subsequent Hospitable conversion back to that draft.
  const client = await app();
  const env = { HOSPITABLE_API_KEY: "hosp-rec-key-777" };
  const actionsRes = await (await client.get("/api/actions", env)).json();
  const dec16Draft = actionsRes.actions.find((draft) => draft.target_date === "2026-12-16");
  assert.ok(dec16Draft);
  await client.post(`/api/actions/${encodeURIComponent(dec16Draft.id)}/decide`, {
    status: "approved",
    decided_by: "oliver",
    asking_cents: "39000",
    note: "Applied P50 trim.",
  }, env);

  const hospFetch = async () => new Response(JSON.stringify({
    data: {
      days: [
        { date: "2026-12-14", status: { available: false, reason: "BOOKED" } },
        { date: "2026-12-15", status: { available: false, reason: "BOOKED" } },
        { date: "2026-12-16", status: { available: false, reason: "BOOKED" } },
        { date: "2026-12-17", status: { available: true, reason: null } },
        { date: "2026-12-18", status: { available: false, reason: "BOOKED" } },
        { date: "2026-12-19", status: { available: true, reason: null } },
        { date: "2026-12-20", status: { available: true, reason: null } },
      ],
    },
  }), { status: 200 });

  const sync = await (await client.post("/connectors/hospitable/sync?format=json", {}, env, hospFetch)).json();
  assert.equal(sync.ok, true);
  assert.equal(sync.learning.converted, 1);
  assert.equal(sync.learning.transitions[0].linked_action_draft_id, dec16Draft.id);

  const updatedLearning = await (await client.get("/api/learning", env)).json();
  assert.equal(updatedLearning.by_signal.undercutting.approved_booked, 1);
  assert.ok(updatedLearning.priors.signal_priors.undercutting.rank_boost > 0);
});

test("Phase 1 roadmap guardrails, handoff promotion, approval queue, and /api/roadmap", async () => {
  const floor = evaluateNightGuardrails({
    night: "2027-03-05",
    askingCents: 20000,
    plNight: { p25_cents: 30000, p50_cents: 40000, p90_cents: 60000 },
  });
  assert.ok(floor.breaches.some((row) => row.rule === "floor_band"));
  assert.equal(floor.severity, "high");

  const ceiling = evaluateNightGuardrails({
    night: "2027-03-06",
    askingCents: 90000,
    plNight: { p25_cents: 30000, p50_cents: 40000, p90_cents: 60000 },
  });
  assert.ok(ceiling.breaches.some((row) => row.rule === "ceiling_band"));

  const unusual = evaluateNightGuardrails({
    night: "2027-03-07",
    askingCents: 50000,
    previousOpenAskCents: 30000,
    plNight: { p25_cents: 25000, p50_cents: 40000, p90_cents: 70000 },
  });
  assert.ok(unusual.breaches.some((row) => row.rule === "unusual_change"));

  const weekend = evaluateWindowGuardrails({
    nights: [
      { night: "2027-03-05", status: "booked", asking_cents: 40000 }, // Friday
      { night: "2027-03-06", status: "open", asking_cents: 35000 }, // Saturday
      { night: "2027-03-07", status: "booked", asking_cents: 42000 }, // Sunday neighbor weekday? Sun is weekend in our helper - use Thu/Fri
    ],
  });
  // Rebuild with Fri open + Thu booked for a clear weekend_gap.
  const weekendClear = evaluateNightGuardrails({
    night: "2027-03-06", // Friday 2027-03-06 is Saturday? Check: 2027-03-05 is Friday.
    askingCents: 35000,
    nights: [
      { night: "2027-03-04", status: "booked", asking_cents: 40000 }, // Thursday
      { night: "2027-03-05", status: "open", asking_cents: 35000 }, // Friday
      { night: "2027-03-06", status: "booked", asking_cents: 42000 },
    ],
  });
  const fri = evaluateNightGuardrails({
    night: "2027-03-05",
    askingCents: 35000,
    nights: [
      { night: "2027-03-04", status: "booked", asking_cents: 40000 },
      { night: "2027-03-05", status: "open", asking_cents: 35000 },
      { night: "2027-03-06", status: "booked", asking_cents: 42000 },
    ],
  });
  assert.ok(fri.breaches.some((row) => row.rule === "weekend_gap"), JSON.stringify(fri));
  assert.ok(weekend.by_night);

  const seedDraft = {
    id: "act:breckhaus-aframe:2027-03-05:pricing",
    property_id: "breckhaus-aframe",
    domain: "pricing",
    owner_bot: "revenue_pulse",
    target_date: "2027-03-05",
    severity: "high",
    title: "Trim ask",
    rationale: "Below P25",
    proposed_action: "Review floor band in PriceLabs",
    status: "pending",
    decided_by: null,
    handoff_payload: { signal: "undercutting" },
  };
  const promoted = promoteDecisionToHandoff(seedDraft, {
    status: "approved",
    decidedBy: "oliver",
    note: "Apply floor trim",
    writtenAt: "2027-03-01T12:00:00.000Z",
  });
  assert.equal(promoted.status, "handoff_written");
  assert.equal(isValidHandoff(promoted.handoff), true);
  assert.equal(promoted.handoff.requires_owner_yes, true);

  const dismissed = promoteDecisionToHandoff(seedDraft, {
    status: "dismissed",
    decidedBy: "kristine",
  });
  assert.equal(dismissed.status, "dismissed");
  assert.equal(dismissed.handoff, null);

  const client = await app();
  const roadmap = await (await client.get("/api/roadmap")).json();
  assert.equal(roadmap.source.canvas_id, "1a1def28-d82a-4b17-8cf5-eb22bac3d102");
  assert.equal(roadmap.counts.integrated, 2);
  assert.equal(roadmapStatus().phases[1].status_in_str_operator, "integrated");
  assert.equal(roadmapStatus().phases[5].status_in_str_operator, "integrated");
  assert.equal(roadmap.pricing_hard_rules.price_changes_allowed, false);

  const dash = await client.get("/");
  assert.equal(dash.status, 200);
  const html = await dash.text();
  assert.match(html, /Approval queue/);
  assert.match(html, /Approve → handoff/);
  assert.match(html, /guest screening template|guest_draft|Heimdall/i);

  const actions = await (await client.get("/api/actions")).json();
  assert.ok(actions.approval_queue.length >= 1);
  assert.ok(actions.approval_queue.some((draft) => draft.domain === "guest_draft"));
  assert.ok(actions.actions.every((draft) => {
    if (draft.domain !== "pricing") return true;
    return draft.guardrails.price_changes_allowed === false
      && draft.guardrails.human_authorization_required === true;
  }));
  const pending = actions.approval_queue.find((draft) => draft.domain === "pricing")
    ?? actions.approval_queue[0];
  const htmlDecide = await client.post(`/actions/${encodeURIComponent(pending.id)}/decide`, {
    status: "approved",
    decided_by: "oliver",
    return_to: "/",
  });
  assert.equal(htmlDecide.status, 303);

  const handoffs = await (await client.get("/api/handoffs")).json();
  assert.ok(handoffs.handoffs.length >= 1);
  assert.equal(handoffs.handoffs[0].valid, true);
});

test("hard rule: PriceLabs undercuts never auto-apply; ask decreases need owner authorization", async () => {
  assert.equal(isSuggestedUndercut(50000, 40000), true);
  assert.equal(isSuggestedUndercut(40000, 50000), false);
  assert.equal(pricingGuardrails().price_changes_allowed, false);

  const blocked = authorizeAskingUpdate({
    previousCents: 50000,
    nextCents: 40000,
    suggestedCents: 40000,
    authorizedBy: null,
    source: "manual",
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.requires_authorization, true);

  const autoBlocked = authorizeAskingUpdate({
    previousCents: 50000,
    nextCents: 40000,
    source: "pricelabs",
    authorizedBy: null,
  });
  assert.equal(autoBlocked.allowed, false);

  const allowed = authorizeAskingUpdate({
    previousCents: 50000,
    nextCents: 40000,
    suggestedCents: 40000,
    authorizedBy: "oliver",
    source: "manual",
  });
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.authorized_by, "oliver");

  const undercutDraft = buildPriceUndercutDraft({
    night: "2027-03-05",
    askingCents: 50000,
    suggestedCents: 42000,
  });
  assert.ok(undercutDraft);
  assert.equal(undercutDraft.guardrails.price_changes_allowed, false);
  assert.equal(undercutDraft.handoff_payload.apply_externally, false);

  const undercutGuard = evaluateNightGuardrails({
    night: "2027-03-05",
    askingCents: 50000,
    plNight: { p25_cents: 30000, p50_cents: 40000, p90_cents: 70000, rec_price_cents: 42000 },
  });
  assert.ok(undercutGuard.breaches.some((row) => row.rule === "pricelabs_undercut"));

  const guestDraft = buildGuestVettingActionDraft({ weekStart: "2026-12-14" });
  assert.equal(guestDraft.domain, "guest_draft");
  assert.equal(guestDraft.owner_bot, "heimdall");
  assert.equal(guestDraft.guardrails.send_allowed, false);
  assert.equal(isValidActionDraft(guestDraft), true);

  const client = await app();
  // Decrease without authorization must fail.
  const denied = await client.post("/week/asking", {
    night: "2026-12-16",
    asking: "100",
  });
  assert.equal(denied.status, 303);
  assert.match(denied.headers.get("location") || "", /authorization|Approve|Lowering/i);

  // Same decrease with Oliver authorization succeeds (local ask only).
  const ok = await client.post("/week/asking", {
    night: "2026-12-16",
    asking: "100",
    authorized_by: "oliver",
  });
  assert.equal(ok.status, 303);
  const okLoc = decodeURIComponent(ok.headers.get("location") || "");
  assert.match(okLoc, /Saved asking rate|authorized by oliver/i);

  // Hospitable sync must not wipe asking_cents on conflict.
  const env = { HOSPITABLE_API_KEY: "hosp-price-lock-key" };
  const before = await (await client.get("/api/week", env)).json();
  const night16 = before.items?.find?.(() => false);
  // Re-read via readiness/open nights after sync
  const hospFetch = async () => new Response(JSON.stringify({
    data: {
      days: [
        { date: "2026-12-14", status: { available: false, reason: "BOOKED" } },
        { date: "2026-12-15", status: { available: false, reason: "BOOKED" } },
        { date: "2026-12-16", status: { available: true, reason: null } },
        { date: "2026-12-17", status: { available: true, reason: null } },
        { date: "2026-12-18", status: { available: false, reason: "BOOKED" } },
        { date: "2026-12-19", status: { available: true, reason: null } },
        { date: "2026-12-20", status: { available: true, reason: null } },
      ],
    },
  }), { status: 200 });
  const sync = await (await client.post("/connectors/hospitable/sync?format=json", {}, env, hospFetch)).json();
  assert.equal(sync.ok, true);
  const weekAfter = await (await client.get("/api/week", env)).json();
  const open16 = weekAfter.items.find((item) => item.date === "2026-12-16");
  assert.ok(open16);
  assert.equal(open16.asking_cents, 10000);
  void night16;
});

test("lodging tax engine detects US vs Spain regimes and never remits", async () => {
  const { detectJurisdiction, buildLodgingTaxSnapshot, buildTaxActionDrafts, normalizeAvalaraTaxPayload, SAMPLE_BRECKENRIDGE_STACK } = await import("../src/engine/tax.js");
  const { resolveLocationProfile, TAX_REGIMES, SPAIN_TOURIST_PROFILE_TEMPLATE } = await import("../src/engine/locationProfile.js");

  const us = detectJurisdiction(resolveLocationProfile({ propertyId: "breckhaus-aframe" }));
  assert.equal(us.regime, TAX_REGIMES.us_lodging);
  assert.equal(us.provider_preference, "avalara_mylodgetax");
  assert.equal(us.jurisdiction_hint, "us-co-summit-breckenridge");

  const spain = detectJurisdiction(resolveLocationProfile({
    propertyId: "madrid-flat",
    profile: { ...SPAIN_TOURIST_PROFILE_TEMPLATE, locality: "Madrid" },
  }));
  assert.equal(spain.regime, TAX_REGIMES.spain_tourist_iva);

  const sample = buildLodgingTaxSnapshot({ propertyId: "breckhaus-aframe" });
  assert.equal(sample.remittance_allowed, false);
  assert.equal(sample.live, false);
  assert.equal(sample.stack.total_rate_bps, SAMPLE_BRECKENRIDGE_STACK.total_rate_bps);
  assert.ok(sample.stack.components.length >= 4);

  const avalaraStack = normalizeAvalaraTaxPayload({
    totalRate: 12.275,
    taxes: [
      { name: "State", rate: 2.9, authority: "CO" },
      { name: "Town", rate: 3.4, authority: "Breck" },
    ],
  }, { locationId: "loc-1" });
  assert.equal(avalaraStack.total_rate_label, "12.275%");
  assert.equal(avalaraStack.components.length, 2);

  const live = buildLodgingTaxSnapshot({
    propertyId: "breckhaus-aframe",
    avalara: { connected: true, location_id: "loc-1", stack: avalaraStack, marketplace: "direct" },
  });
  assert.equal(live.live, true);
  assert.equal(live.provider, "avalara_mylodgetax");
  assert.equal(live.remittance_allowed, false);

  const drafts = buildTaxActionDrafts({ tax: sample, weekStart: "2026-12-14" });
  assert.ok(drafts.length >= 1);
  assert.ok(drafts.every((d) => d.domain === "tax" && d.guardrails.remittance_allowed === false));
  assert.ok(drafts.every((d) => isValidActionDraft(d)));
});

test("demand layer stages min-stay and channel drafts behind approval", async () => {
  const { buildDemandSnapshot, buildDemandActionDrafts } = await import("../src/engine/demand.js");
  const week = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"];
  const nights = week.map((night) => ({
    night,
    status: ["2026-12-14", "2026-12-15", "2026-12-18"].includes(night) ? "booked" : "open",
    asking_cents: 45000,
  }));
  const events = [{
    id: "ullr",
    name: "Breckenridge Ullr Fest",
    starts_on: "2026-12-17",
    ends_on: "2026-12-19",
    detail: "Pray-for-snow festival",
    source: "https://gobreck.com/event/ullr-fest/",
    confidence: "needs_review",
  }];
  const demand = buildDemandSnapshot({ week, nights, events });
  assert.ok(demand.signals.some((s) => s.kind === "event"));
  assert.equal(demand.auto_apply_allowed, false);
  assert.ok(demand.pressure_score >= 1);

  const drafts = buildDemandActionDrafts({ demand, weekStart: "2026-12-14" });
  assert.ok(drafts.length >= 1);
  assert.ok(drafts.every((d) => d.domain === "demand"));
  assert.ok(drafts.every((d) => d.guardrails.price_changes_allowed === false));
  assert.ok(drafts.every((d) => d.guardrails.calendar_writes_allowed === false));
  assert.ok(drafts.every((d) => isValidActionDraft(d)));
  assert.ok(drafts.some((d) => /min-stay|channel|off-market|demand/i.test(d.proposed_action)));
});

test("dashboard one-sheet exposes tax, demand, authorize zones; APIs return snapshots", async () => {
  const client = await app();
  const dash = await client.get("/");
  assert.equal(dash.status, 200);
  const html = await dash.text();
  assert.match(html, /Owner authorize|Approval queue/i);
  assert.match(html, /Automated suggestions|Top moves/i);
  assert.match(html, /Tax engine|Lodging tax/i);
  assert.match(html, /Demand layer|Pressure/i);
  assert.match(html, /Credential bridge/i);
  assert.match(html, /never auto-reprices|Owner Authorize required|Hard rule/i);

  const tax = await (await client.get("/api/tax")).json();
  assert.equal(tax.detection.regime, "us_lodging");
  assert.equal(tax.remittance_allowed, false);
  assert.ok(tax.stack.total_rate_label);

  const demand = await (await client.get("/api/demand")).json();
  assert.ok(Array.isArray(demand.signals));
  assert.equal(demand.auto_apply_allowed, false);

  const creds = await (await client.get("/api/credentials")).json();
  assert.ok(creds.bridge.some((row) => row.name === "HOSPITABLE_API_KEY" && row.required));
  assert.ok(creds.bridge.some((row) => row.name === "AVALARA_MYLODGETAX_API_KEY"));
  assert.ok(creds.bridge.some((row) => row.name === "PriceLabs-Cortana MCP"));

  const actions = await (await client.get("/api/actions")).json();
  assert.ok(actions.approval_queue.some((d) => d.domain === "tax"));
  assert.ok(actions.approval_queue.some((d) => d.domain === "demand"));
  assert.ok(actions.actions.every((d) => d.guardrails.price_changes_allowed === false));

  const status = await (await client.get("/api/status")).json();
  assert.equal(status.secrets.length, 2);
  assert.ok(status.optional_secrets.some((s) => s.name === "AVALARA_MYLODGETAX_API_KEY"));
  assert.ok(status.connectors.some((c) => c.vendor === "avalara_mylodgetax"));
  assert.ok(status.connectors.some((c) => c.vendor === "demand_feeds"));
});
