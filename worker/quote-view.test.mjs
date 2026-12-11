import assert from "node:assert/strict";
import fs from "node:fs";
import { cachedEntry, formatUsdFromCents, likelyStayLengths, priceDisplayMode, quoteView } from "./quote-view.js";

const worker = fs.readFileSync(new URL("./breckhaus-basecamp-test.js", import.meta.url), "utf8");
const source = fs.readFileSync(new URL("./quote-view.js", import.meta.url), "utf8");
const inlined = source.slice(source.indexOf("function formatUsdFromCents"), source.indexOf("\nexport {")).trim();
assert.ok(worker.includes(inlined), "worker must keep the same quote rules as quote-view.js");

const literal = worker.match(/const V303_RESERVE_INJECT = ("(?:\\.|[^"\\])*");/)[1];
const inject = JSON.parse(literal);
for (const name of ["cachedEntry", "priceDisplayMode", "likelyStayLengths"]) {
  const mod = source.match(new RegExp(`function ${name}[\\s\\S]*?\\n\\}`))[0];
  const client = inject.match(new RegExp(`function ${name}[\\s\\S]*?\\n  \\}`))[0].replace(/^  /gm, "");
  assert.equal(client, mod, name + " in the reserve dialog must match quote-view.js");
}

assert.deepEqual(likelyStayLengths(2), [2, 3, 7]);
assert.deepEqual(likelyStayLengths(3), [3, 7]);
assert.deepEqual(likelyStayLengths(7), [7]);
assert.deepEqual(likelyStayLengths(0), [1, 3, 7]);

assert.equal(formatUsdFromCents(19800), "$198.00");
assert.equal(formatUsdFromCents(265614), "$2,656.14");
assert.equal(formatUsdFromCents(-500), "-$5.00");

function money(cents, text) {
  return { currency: "USD", amount: String(cents), formatted_string: text, formatted_decimal: text.replace(/[$,]/g, "") };
}
function sample() {
  return {
    data: {
      quote_id: "quote-a",
      checkin: "2026-12-14",
      checkout: "2026-12-17",
      nights: 3,
      num_guests: { adults: 2, children: 0, infants: 0, pets: 0 },
      sub_total: { title: "$637.87 x 3 nights", value: money(191360, "$1,913.60") },
      service_fee: money(9454, "$94.54"),
      fees: { cleaning_fee: { title: "Cleaning fee", value: money(45000, "$450.00") } },
      discounts: [],
      taxes: [
        { title: "County lodging tax", value: money(4728, "$47.28") },
        { title: "State sales tax", value: money(6855, "$68.55") },
        { title: "County sales tax", value: money(4728, "$47.28") },
        { title: "Special sales tax", value: money(3489, "$34.89") }
      ],
      total: money(265614, "$2,656.14"),
      security_deposit: { amount: { formatted_amount: "$1,000.00", amount_in_cents: 100000 } }
    }
  };
}

const view = quoteView(sample());
assert.deepEqual(view.lines.map((line) => line.label), [
  "$637.87 x 3 nights",
  "Cleaning fee",
  "Service fee",
  "Estimated taxes"
]);
assert.equal(view.lines[3].amount, "$198.00");
assert.equal(view.total, "$2,656.14");
assert.equal(JSON.stringify(view).includes("1,000"), false);
assert.equal(JSON.stringify(view).toLowerCase().includes("deposit"), false);

const depositBesideTotal = sample();
depositBesideTotal.data.fees.security_deposit = { title: "Refundable security deposit", value: money(100000, "$1,000.00") };
const beside = quoteView(depositBesideTotal);
assert.equal(beside.total, "$2,656.14");
assert.equal(JSON.stringify(beside).toLowerCase().includes("deposit"), false);

const depositInsideTotal = sample();
depositInsideTotal.data.fees.security_deposit = { title: "Refundable security deposit", value: money(100000, "$1,000.00") };
depositInsideTotal.data.total = money(365614, "$3,656.14");
assert.equal(quoteView(depositInsideTotal), null);

const wrongTotal = sample();
wrongTotal.data.total = money(265000, "$2,650.00");
assert.equal(quoteView(wrongTotal), null);

const cache = {};
const key = "2026-12-14|2026-12-17|2|0";
const other = "2026-12-14|2026-12-17|3|0";
cache[key] = { view, at: 1_000, verified: true };
assert.equal(cachedEntry(cache, other), null);
assert.equal(priceDisplayMode(cachedEntry(cache, other), 1_000, false), "pending");
assert.equal(priceDisplayMode(cache[key], 1_000, false), "confirmed");
assert.equal(priceDisplayMode(cache[key], 30_000, true), "confirming");
assert.equal(priceDisplayMode(cache[key], 61_001, false), "pending");
assert.equal(priceDisplayMode({ view, at: 1_000, verified: false }, 1_000, false), "confirming");

const quoteHandler = worker.slice(worker.indexOf("async function handleQuote"), worker.indexOf("async function handleBookLive"));
assert.equal(quoteHandler.includes("caches.default"), false);
assert.match(quoteHandler, /Cache-Control": "no-store"/);
assert.equal(worker.includes('url.pathname === "/api/quote"'), true);
assert.equal(inject.includes("Refundable security deposit"), false);
assert.equal(inject.includes("$1,000.00"), false);
assert.equal(inject.includes("$6,991.99"), false);
assert.match(inject, /\.bh302-d\{height:34px/);
assert.match(inject, /\.bh302-guests\{[^}]*margin-top:32px/);
assert.match(inject, /\.bh302-price\{margin-top:32px\}/);
assert.match(inject, /\.bh302-policy\{margin-top:32px\}/);
assert.match(inject, /\.bh302-faq\{margin-top:16px\}/);
assert.match(inject, /\.bh302-f\{[^}]*margin-top:36px/);
assert.match(inject, /cache:'no-store'/);
assert.match(inject, /paintPrice\('confirmed', quote\)/);

console.log("quote-view tests passed");
