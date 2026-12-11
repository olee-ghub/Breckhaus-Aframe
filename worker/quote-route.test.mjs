import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { bookingCalendarDays, quoteView } from "./quote-view.js";

const workerSource = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "breckhaus-basecamp-test.js"),
  "utf8"
);

function constant(name) {
  const m = workerSource.match(new RegExp(`const ${name} = "([^"]+)";`));
  assert.ok(m, name + " is missing from the worker");
  return m[1];
}

function liveQuoteRequest() {
  const start = workerSource.indexOf("function hospitableQuoteRequest");
  const end = workerSource.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start, "hospitableQuoteRequest is missing from the worker");
  const fn = workerSource.slice(start, end);
  const fetchUrl = fn.match(/fetchWithTimeout\("([^"]+)"\s*\+\s*HOSPITABLE_LISTING_ID\s*\+\s*"(\/quote)"/);
  assert.ok(fetchUrl, "live quote request is missing its Hospitable quote fetch");
  return fetchUrl[1] + constant("HOSPITABLE_LISTING_ID") + fetchUrl[2];
}

function calendarUrl(start, end) {
  return "https://api.hospitable.com/bookings/api/widget/properties/" + constant("HOSPITABLE_PROPERTY_UUID") +
    "/calendar?start_date=" + start + "&end_date=" + end;
}

function ymd(d) {
  return d.toISOString().slice(0, 10);
}

// Pick bookable stays from Hospitable's live calendar instead of fixed dates,
// which stop working once someone books them.
async function bookableStays(count) {
  const from = new Date(Date.now() + 30 * 86400000);
  const to = new Date(from.getTime() + 85 * 86400000);
  const dates = [];
  for (let t = from.getTime(); t <= to.getTime(); t += 86400000) dates.push(ymd(new Date(t)));
  const res = await fetch(calendarUrl(dates[0], dates[dates.length - 1]), { headers: { accept: "application/json" } });
  assert.equal(res.status, 200);
  const days = bookingCalendarDays(await res.json(), dates);
  const stays = [];
  for (let i = 0; i < days.length && stays.length < count; i++) {
    const d = days[i];
    if (!d.available || d.closed_for_checkin) continue;
    const nights = Math.max(d.min_stay || 1, 3);
    const out = days[i + nights];
    if (!out || out.closed_for_checkout) continue;
    if (days.slice(i, i + nights).every((n) => n.available && n.price)) {
      stays.push({ checkin: d.date, checkout: out.date, nights: days.slice(i, i + nights) });
      i += nights + 7;
    }
  }
  assert.ok(stays.length > 0, "no bookable stay found in the next few months");
  return stays;
}

test("live quote request does not use the /widget path", () => {
  const url = new URL(liveQuoteRequest());
  const segments = url.pathname.split("/").filter(Boolean);
  assert.equal(url.origin, "https://api.hospitable.com");
  assert.equal(segments.includes("widget"), false);
  assert.deepEqual(segments, ["bookings", "api", "properties", "1419246", "quote"]);
});

test("calendar nightly prices equal Hospitable's quoted nights, and quotes add up", async () => {
  for (const stay of await bookableStays(2)) {
    const response = await fetch(liveQuoteRequest(), {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", "user-agent": "BreckhausQuoteCheck/1.0" },
      body: JSON.stringify({ checkin: stay.checkin, checkout: stay.checkout, num_guests: { adults: 2, children: 0, infants: 0 }, pets: 0 })
    });
    const text = await response.text();
    assert.equal(response.status, 200, text);
    const view = quoteView(JSON.parse(text), { checkin: stay.checkin, checkout: stay.checkout, adults: 2, children: 0 });
    assert.ok(view, `quote ${stay.checkin}..${stay.checkout} did not add up: ${text.slice(0, 300)}`);
    assert.deepEqual(view.nightly.map((n) => n.cents), stay.nights.map((n) => n.price.amount));
  }
});
