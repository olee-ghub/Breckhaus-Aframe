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

test("reserve popup shows five price lines between the guest cap and the FAQ link", () => {
  assert.equal(inject.includes("Maximum 8 guests."), true);
  assert.equal(inject.includes(">Clear<"), true);
  assert.equal(inject.includes(">Continue<"), true);
  assert.equal(inject.includes("location.href=bookPath()"), true);
  assert.equal(inject.includes("security_deposit"), false);
  assert.equal(inject.includes("Checking the total"), false);
  assert.equal(inject.includes("data.total"), true);
  assert.equal(inject.includes("Cleaning fee"), true);
  assert.equal(inject.includes("Service fee"), true);
  assert.equal(inject.includes("Estimated taxes"), true);
  assert.equal(inject.includes("Full refund if you cancel 45 or more days out."), false);
  assert.equal(inject.includes("See refund policy in FAQ"), false);
  assert.equal(inject.includes("font-size:smaller!important"), false);
  assert.equal(inject.includes("max-width:26rem"), true);
  assert.equal(inject.includes("font:400 15px/1"), true);
  assert.equal(inject.includes("padding:6px 16px 0"), true);
  assert.equal(inject.includes("@media (max-width:1024px){#bh-v302-dlg .bh302-h{padding-bottom:12px}}"), true);
  assert.equal(inject.includes(".bh302-quote{display:flex;flex-direction:column;gap:6px;"), true);
  assert.equal(inject.includes(".bh302-qrow.is-total{font-weight:700;margin-top:8px;color:#e6c14a}"), true);
  assert.equal(inject.includes("#bh-v302-dlg .bh302-qrow.is-total,#bh-v302-dlg .bh302-qrow.is-total span{font-weight:700!important}"), true);
  assert.equal(inject.includes(".bh302-deposit{margin:2px 0 0;"), true);
  assert.equal(phone.includes("#bh-v302-dlg .bh302-qrow.is-total,#bh-v302-dlg .bh302-qrow.is-total span{font-weight:700!important}"), true);
  assert.equal(inject.includes("Refundable security deposit — $1,000"), true);
  assert.equal(inject.includes("nightLineLabel"), true);
  const dialog = inject.slice(inject.indexOf('<dialog id="bh-v302-dlg"'), inject.indexOf("<script"));
  const order = [
    "bh302-cal",
    "Adults",
    "Children",
    "Maximum 8 guests.",
    "bh302-q-night",
    "bh302-q-clean",
    "bh302-q-service",
    "Estimated taxes",
    "bh302-q-total",
    "Refundable security deposit — $1,000",
    "See cancellation policy in FAQ",
    ">Clear<",
    ">Continue<"
  ];
  let at = -1;
  for (const mark of order) {
    const next = dialog.indexOf(mark);
    assert.ok(next > at, mark);
    at = next;
  }
  const script = inject.slice(inject.indexOf("<script"));
  assert.equal(/\$\d/.test(dialog.replace("Refundable security deposit — $1,000", "")), false);
  assert.equal(script.includes("function refreshQuote(){}"), false);
  assert.equal(script.includes("moneyString(data.total)"), true);
});

test("phone sheet rules are still the live sheet", () => {
  assert.equal(phone.includes('id="bh-v306-phone-type"'), true);
  assert.equal(phone.includes("top:var(--nav-h,76px)!important"), true);
  assert.equal(phone.includes("bottom:0!important"), true);
  assert.equal(phone.includes("bottom:3rem!important"), false);
  assert.equal(phone.includes('id="bh-v306-phone-scrim"'), true);
});

test("reserve dialog traps focus and names its controls", () => {
  assert.equal(inject.includes("function focusFirst()"), true);
  assert.equal(inject.includes("ev.key!=='Tab'"), true);
  assert.equal(inject.includes('aria-label="Close"'), true);
  assert.equal(inject.includes('id="bh302-a-label">Adults (ages 13+)'), true);
  assert.equal(inject.includes('id="bh302-c-label">Children (ages 2&#8211;12)'), true);
  assert.equal(inject.includes("bh302-a-hint"), false);
  assert.equal(inject.includes("bh302-c-hint"), false);
  assert.equal(inject.includes("Fewer Adults"), true);
  assert.equal(inject.includes("More Children"), true);
});
