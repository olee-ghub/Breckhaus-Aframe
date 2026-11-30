import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const workerSource = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "breckhaus-basecamp-test.js"),
  "utf8"
);

const STAYS = [
  { checkin: "2026-12-14", checkout: "2026-12-17" },
  { checkin: "2026-12-17", checkout: "2026-12-20" },
];

function liveQuoteRequest() {
  const start = workerSource.indexOf("async function handleBookLive");
  const end = workerSource.indexOf("\nvar worker_default", start);
  assert.ok(start >= 0 && end > start, "handleBookLive is missing from the worker");
  const fn = workerSource.slice(start, end);
  const prop = fn.match(/const PROP = "(\d+)"/);
  const fetchUrl = fn.match(/fetch\("([^"]+)"\s*\+\s*PROP\s*\+\s*"(\/quote)"/);
  assert.ok(prop, "live quote handler is missing PROP");
  assert.ok(fetchUrl, "live quote handler is missing its Hospitable quote fetch");
  return fetchUrl[1] + prop[1] + fetchUrl[2];
}

test("reserve sheet uses the live nightly quote and the 45-day headline", () => {
  const start = workerSource.indexOf("const V303_RESERVE_INJECT");
  const end = workerSource.indexOf("async function maybeRewriteHtml");
  assert.ok(start >= 0 && end > start, "reserve sheet inject is missing");
  const inject = workerSource.slice(start, end);
  assert.match(inject, /Full refund if you cancel 45 or more days out\./);
  assert.match(inject, />see full policy</);
  assert.equal(inject.includes("<strong>Full refund if you cancel 45"), false);
  assert.equal(inject.includes("<b>Full refund if you cancel 45"), false);
  assert.match(inject, /per_night_sub_total/);
  assert.match(inject, /https:\/\/api\.hospitable\.com\/bookings\/api\/properties\/1419246\/quote/);
  assert.match(inject, /Maximum 8 guests\. Pets are not allowed\./);
  assert.equal(/\$\d[\d,]*(?:\.\d{2})?\s+per night/.test(inject), false);
  const book = workerSource.slice(
    workerSource.indexOf("async function handleBookLive"),
    workerSource.indexOf("\nvar worker_default")
  );
  assert.match(book, /https:\/\/api\.hospitable\.com\/bookings\/api\/properties\/" \+ PROP \+ "\/quote/);
});

test("live quote request does not use the /widget path", () => {
  const url = new URL(liveQuoteRequest());
  const segments = url.pathname.split("/").filter(Boolean);
  assert.equal(url.origin, "https://api.hospitable.com");
  assert.equal(segments.includes("widget"), false);
  assert.deepEqual(segments, ["bookings", "api", "properties", "1419246", "quote"]);
});

for (const stay of STAYS) {
  test(`quote ${stay.checkin} to ${stay.checkout} returns 200 with a total`, async () => {
    const url = liveQuoteRequest();
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "user-agent": "BreckhausQuoteCheck/1.0",
      },
      body: JSON.stringify({
        checkin: stay.checkin,
        checkout: stay.checkout,
        num_guests: { adults: 2, children: 0, infants: 0 },
        pets: 0,
      }),
    });
    const text = await response.text();
    assert.notEqual(response.status, 404, text);
    assert.equal(response.status, 200, text);
    assert.equal(/could not be found/i.test(text), false, text);
    const json = JSON.parse(text);
    const total = json && json.data && json.data.total;
    assert.equal(json.data.checkin, stay.checkin);
    assert.equal(json.data.checkout, stay.checkout);
    assert.ok(total && typeof total === "object", "quote response has no total");
    assert.match(String(total.amount || ""), /^\d+$/);
    assert.match(String(total.formatted_string || ""), /^\$/);
  });
}
