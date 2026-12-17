#!/usr/bin/env node
/**
 * Smoke test: mint a Direct-site quote and confirm Hospitable can reload it
 * under the same site_id (the failure mode behind QUOTE_LOAD_FAILED).
 *
 * Usage: node scripts/hospitable-quote-handoff-smoke.mjs
 * Optional: CHECKIN=YYYY-MM-DD CHECKOUT=YYYY-MM-DD
 */
const LISTING = "1419246";
const SITE = "a19dafb9-8826-4c24-a30d-e7f4b77b2643";
const BAD_SITE = "74e2ebe3";

function ymd(d) {
  return d.toISOString().slice(0, 10);
}
function defaultDates() {
  const start = new Date();
  start.setUTCDate(start.getUTCDate() + 40);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 3);
  return { checkin: ymd(start), checkout: ymd(end) };
}

async function mint(siteId) {
  const { checkin, checkout } = {
    checkin: process.env.CHECKIN || defaultDates().checkin,
    checkout: process.env.CHECKOUT || defaultDates().checkout,
  };
  const body = {
    checkin,
    checkout,
    num_guests: { adults: 2, children: 0, infants: 0 },
    pets: 0,
  };
  if (siteId) body.site_id = siteId;
  const res = await fetch(`https://api.hospitable.com/bookings/api/properties/${LISTING}/quote`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, checkin, checkout, json };
}

async function reloadQuote(quoteId, siteId) {
  const url = `https://api.hospitable.com/bookings/api/properties/${LISTING}/quote/${quoteId}?site_id=${encodeURIComponent(siteId)}`;
  const res = await fetch(url, { headers: { accept: "application/json" } });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const results = [];
try {
  // 1) Short id must not mint
  const bad = await mint(BAD_SITE);
  assert(bad.status === 400, `expected 400 minting with ${BAD_SITE}, got ${bad.status}`);
  results.push(`ok: ${BAD_SITE} mint rejected (${bad.status})`);

  // 2) UUID mint must bind site_id
  const good = await mint(SITE);
  assert(good.status === 200, `UUID mint failed: ${good.status} ${JSON.stringify(good.json).slice(0, 200)}`);
  const data = good.json.data || {};
  assert(data.quote_id, "missing quote_id");
  assert(data.site_id === SITE, `mint site_id=${data.site_id} expected ${SITE}`);
  results.push(`ok: UUID mint bound site_id + quote_id ${data.quote_id}`);

  // 3) Reload under UUID must work
  const reloadOk = await reloadQuote(data.quote_id, SITE);
  assert(reloadOk.status === 200, `reload under UUID failed: ${reloadOk.status}`);
  assert(reloadOk.json?.data?.quote_id === data.quote_id, "reload quote_id mismatch");
  results.push("ok: checkout reload under UUID site_id");

  // 4) Reload under short id must fail (the production bug)
  const reloadBad = await reloadQuote(data.quote_id, BAD_SITE);
  assert(reloadBad.status >= 400, `expected reload under ${BAD_SITE} to fail, got ${reloadBad.status}`);
  results.push(`ok: reload under ${BAD_SITE} rejected (${reloadBad.status})`);

  // 5) No-site mint must not be treated as Direct checkout-ready
  const external = await mint(null);
  assert(external.status === 200, `no-site mint failed: ${external.status}`);
  assert(external.json?.data?.site_id === "external" || external.json?.data?.site_id !== SITE,
    "no-site mint unexpectedly bound to Direct site");
  const extReload = await reloadQuote(external.json.data.quote_id, SITE);
  assert(extReload.status >= 400, "external quote must not reload under Direct site");
  results.push("ok: external quotes cannot load on Direct checkout");

  console.log(results.join("\n"));
  console.log("PASS hospitable quote handoff smoke");
  process.exit(0);
} catch (err) {
  console.error("FAIL", err.message);
  console.error(results.join("\n"));
  process.exit(1);
}
