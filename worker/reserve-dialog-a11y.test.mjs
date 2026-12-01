import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const workerSource = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "breckhaus-basecamp-test.js"),
  "utf8"
);

function evalConsts() {
  const start = workerSource.indexOf("const V303_RESERVE_INJECT");
  const end = workerSource.indexOf("async function maybeRewriteHtml");
  assert.ok(start >= 0 && end > start, "reserve inject constants missing");
  return new Function(
    workerSource.slice(start, end) + "\nreturn { inject: V303_RESERVE_INJECT, phone: V306_PHONE_TYPE };"
  )();
}

const { inject, phone } = evalConsts();

test("dialog quote request stays on the property quote route", () => {
  const url = inject.split("QUOTE_API='")[1].split("'")[0];
  assert.equal(url, "https://api.hospitable.com/bookings/api/properties/1419246/quote");
  assert.equal(url.includes("widget"), false);
});

test("reserve popup shows dates and guests without a price", () => {
  assert.equal(inject.includes("Choose check-in, checkout, and guests."), false);
  assert.equal(inject.includes("Pets are not allowed"), false);
  assert.equal(inject.includes("Maximum 8 guests."), true);
  assert.equal(inject.includes(">Clear<"), true);
  assert.equal(inject.includes(">Continue<"), true);
  assert.equal(inject.includes("location.href=bookPath()"), true);
  assert.equal(inject.includes("security_deposit"), false);
  assert.equal(inject.includes("Checking the total"), false);
  assert.equal(inject.includes("bh302-rate"), false);
  assert.equal(inject.includes("data.total"), false);
  assert.equal(inject.includes("per_night_sub_total"), false);
  assert.equal(inject.includes("Cleaning fee"), false);
  assert.equal(inject.includes("Service fee"), false);
  assert.equal(inject.includes("Estimated taxes"), false);
  assert.equal(inject.includes("Full refund if you cancel 45 or more days out."), false);
  assert.equal(inject.includes("See refund policy in FAQ"), false);
  assert.equal(inject.includes("see an FAQ"), false);
  assert.equal(
    inject.includes('<p class="bh302-policy"><a class="bh302-policy-more" id="bh302-policy" href="#cancellation">See cancellation policy in FAQ</a></p>'),
    true
  );
  assert.equal(inject.includes("font-size:smaller!important"), true);
  assert.equal(inject.includes("font-weight:400"), true);
  assert.equal(inject.includes("<strong>"), false);
  const dialog = inject.slice(inject.indexOf('<dialog id="bh-v302-dlg"'), inject.indexOf("<script"));
  const script = inject.slice(inject.indexOf("<script"));
  assert.equal(/\$\d/.test(dialog), false);
  assert.equal(/\$\d/.test(script), false);
  assert.equal(script.includes("function refreshQuote(){}"), true);
});

test("phone sheet rules are still the live sheet", () => {
  assert.equal(phone.includes('id="bh-v306-phone-type"'), true);
  assert.equal(phone.includes("bottom:3rem!important"), true);
  assert.equal(phone.includes('id="bh-v306-phone-scrim"'), true);
});

test("reserve dialog traps focus and names its controls", () => {
  assert.equal(inject.includes("function focusFirst()"), true);
  assert.equal(inject.includes("ev.key!=='Tab'"), true);
  assert.equal(inject.includes('aria-label="Close"'), true);
  assert.equal(inject.includes('id="bh302-a-label">Adults'), true);
  assert.equal(inject.includes('id="bh302-c-label">Children'), true);
  assert.equal(inject.includes("Fewer Adults"), true);
  assert.equal(inject.includes("More Children"), true);
});
