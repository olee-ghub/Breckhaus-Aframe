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

test("nightly price stays, and cancellation is one unbolded line", () => {
  assert.equal(inject.includes("return formatted+' per night';"), true);
  assert.equal(inject.includes("Checking the nightly rate"), true);
  assert.equal(inject.includes("Choose check-in, checkout, and guests."), false);
  assert.equal(
    inject.includes('Full refund if you cancel 45 or more days out. <a class="bh302-policy-more" id="bh302-policy" href="#cancellation">see an FAQ</a>'),
    true
  );
  assert.equal(inject.includes("white-space:nowrap"), true);
  assert.equal(inject.includes("<strong>"), false);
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
