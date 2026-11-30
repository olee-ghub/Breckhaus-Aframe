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

test("live quote handler limits by IP before calling Hospitable", () => {
  const start = workerSource.indexOf("async function handleBookLive");
  const end = workerSource.indexOf("\nvar worker_default", start);
  const fn = workerSource.slice(start, end);
  const limitAt = fn.indexOf("quoteLimitResponse");
  const fetchAt = fn.indexOf('fetch("https://api.hospitable.com/bookings/api/properties/"');
  assert.ok(limitAt >= 0 && fetchAt > limitAt, "rate limit must run before the quote fetch");
  assert.match(workerSource, /QUOTE_RATE_LIMITER/);
  assert.match(workerSource, /status:\s*429/);
  assert.match(workerSource, /cf-connecting-ip/);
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
