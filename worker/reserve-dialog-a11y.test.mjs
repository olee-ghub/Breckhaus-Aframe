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

test("reserve popup is a single-month sheet with no prices", () => {
  assert.equal(inject.includes("Maximum 8 guests."), true);
  assert.equal(inject.includes(">Clear<"), true);
  assert.equal(inject.includes(">Continue<"), true);
  assert.equal(inject.includes("Continue to booking"), false);
  assert.equal(inject.includes("location.href=bookPath()"), true);
  assert.equal(inject.includes("security_deposit"), false);
  assert.equal(inject.includes("Checking the total"), false);
  assert.equal(inject.includes("data.total"), true);
  assert.equal(inject.includes("Full refund if you cancel 45 or more days out."), false);
  assert.equal(inject.includes("See refund policy in FAQ"), false);
  assert.equal(inject.includes("font-size:smaller!important"), false);
  assert.equal(inject.includes("max-width:26rem"), true);
  assert.equal(inject.includes("font:400 17px/1"), true);
  assert.equal(inject.includes("padding:6px 16px 0"), true);
  assert.equal(inject.includes("@media (max-width:1024px){#bh-v302-dlg .bh302-h{padding-bottom:8px}}"), true);
  assert.equal(inject.includes("@media (min-width:600px) and (max-width:1024px){#bh-v302-dlg .bh302-dow{font-size:13px;line-height:14px;height:14px}#bh-v302-dlg .bh302-date,#bh-v302-dlg .bh302-date b{font-size:13px;line-height:13px}#bh-v302-dlg .bh302-price{font-size:14.3px;line-height:14.3px}}"), true);
  assert.equal(inject.includes("font-size:10px"), true);
  assert.equal(inject.includes("aspect-ratio:1/1"), true);
  assert.equal(inject.includes("bh302-price"), true);
  assert.equal(inject.includes("bh302-date"), true);
  assert.equal(inject.includes("nightPriceText"), true);
  assert.equal(phone.includes("height:28px!important"), false);
  assert.equal(inject.includes("margin:24px 16px 0"), true);
  assert.equal(inject.includes("gap:6px"), true);
  assert.equal(inject.includes("function monthCells("), true);
  assert.equal(inject.includes('id="bh302-grid2"'), false);
  assert.equal(inject.includes("bh302-month2"), false);
  assert.equal(inject.includes("padding:4px 0;margin-bottom:12px"), true);
  assert.equal(inject.includes('font:400 17px/1.5 "Jost",system-ui,sans-serif;font-weight:400;padding:4px 0'), true);
  assert.equal(phone.includes("line-height:1.5!important;padding:4px 0!important"), true);
  assert.equal(inject.includes("-webkit-appearance:none"), true);
  assert.equal(inject.includes("#bh-v302-dlg .bh302-x:focus-visible"), true);
  assert.equal(phone.includes("gap:4px!important"), true);
  assert.equal(inject.includes("Refundable security deposit applies"), false);
  assert.equal(inject.includes("Refundable security deposit — $1,000"), false);
  assert.equal(inject.includes("nightLineLabel"), true);
  const dialog = inject.slice(inject.indexOf('<dialog id="bh-v302-dlg"'), inject.indexOf("<script"));
  assert.equal(dialog.includes("Cleaning fee"), false);
  assert.equal(dialog.includes("Service fee"), false);
  assert.equal(dialog.includes("Estimated taxes"), false);
  assert.equal(dialog.includes("bh302-q-night"), false);
  assert.equal(dialog.includes("bh302-q-total"), false);
  const order = [
    "bh302-cal",
    "bh302-grid",
    "Adults ",
    "(ages 13+)",
    "Children ",
    "(ages 2&#8211;12)",
    "Maximum 8 guests.",
    'href="#faq">Cancellation Policy',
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
  assert.equal(/\$\d/.test(dialog), false);
  assert.equal(script.includes("function refreshQuote(){}"), false);
  assert.equal(script.includes("moneyString(data.total)"), true);
  assert.equal(script.includes("QUOTE_API="), true);
  assert.equal(script.includes("function paintWhen()"), true);
  assert.equal(script.includes("Night Stay - "), true);
  assert.equal(script.includes("if(s.getFullYear()!==e.getFullYear()) end+=', '+e.getFullYear();"), true);
  assert.equal(script.includes("else if(s) el.textContent=whenText(s, false);"), true);
  assert.equal(inject.includes(".bh302-when{margin:24px 16px 0;font:400 18px/1.35"), true);
  assert.equal(inject.includes("#2C261E"), false);
});

test("open nights keep a price and show the live minimum", () => {
  const script = inject.slice(inject.indexOf("<script"));
  assert.equal(script.includes("else if(info.closed_for_checkin && info.closed_for_checkout) cls+=' blocked'"), false);
  assert.equal(script.includes("function noEndpoint"), false);
  assert.equal(script.includes("d.getMonth()===11"), false);
  assert.equal(script.includes("!i.closed_for_checkin;"), true);
  assert.equal(script.includes("i.closed_for_checkout) return false;"), true);
  assert.equal(script.includes("Minimum '+n+' nights"), true);
  assert.equal(script.includes("showDayPop('Check-in not offered this day.')"), true);
  assert.equal(script.includes("showDayPop('Check-out not offered this day.')"), true);
  assert.equal(script.includes("pop.classList.add('on','bh302-daynote')"), true);
  assert.equal(inject.includes("#bh-v302-dlg .bh302-minpop.bh302-daynote{font-size:10px;line-height:10px}"), true);
  assert.equal(inject.includes("@media (min-width:600px) and (max-width:1024px){#bh-v302-dlg .bh302-minpop.bh302-daynote{font-size:13px;line-height:13px}}"), true);
  assert.equal(phone.includes("#bh-v302-dlg .bh302-minpop.bh302-daynote{font-size:9px!important;line-height:9px!important}"), true);
  assert.equal(script.includes("function beginCheckin(t, info)"), true);
  assert.equal(script.includes("setErr(noEndpoint(t)"), false);
  assert.equal(inject.includes("font:440 9px/10px \"Jost\",system-ui,sans-serif;letter-spacing:0}"), true);
  assert.equal(inject.includes("#bh-v302-dlg .bh302-dow,#bh-v302-dlg .bh302-date,#bh-v302-dlg .bh302-date b,#bh-v302-dlg .bh302-min,#bh-v302-dlg .bh302-minpop{font-weight:440!important"), true);
  assert.equal(inject.includes("color:#D1A35C;font-size:11px;font-weight:586"), true);
  assert.equal(inject.includes('class="bh302-minpop"'), true);
  assert.equal(script.includes("minLabel+' nt</span>'"), true);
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
  assert.equal(inject.includes('id="bh302-a-label">Adults <span class="bh302-age">(ages 13+)</span>'), true);
  assert.equal(inject.includes('id="bh302-c-label">Children <span class="bh302-age">(ages 2&#8211;12)</span>'), true);
  assert.equal(inject.includes("#bh-v302-dlg .bh302-age{color:#DCD8D0"), true);
  assert.equal(inject.includes(".bh302-when{margin:24px 16px 0;font:400 18px/1.35 \"Jost\",system-ui,sans-serif;font-weight:400;color:var(--gold,#C8923A)}"), true);
  assert.equal(inject.includes(".bh302-deposit{margin:2px 0 0;font:400 18px/1.35 \"Jost\",system-ui,sans-serif;color:#9A9488}"), true);
  assert.equal(inject.includes("color:#D1A35C;text-decoration:underline;text-underline-offset:.3em"), true);
  assert.equal(inject.includes(".bh302-d.wknd{background-color:#68645f;color:#1a1814}"), true);
  assert.equal(inject.includes(".bh302-policy{opacity:1;font-weight:400;margin-bottom:20px}"), true);
  assert.equal(inject.includes("#e8d6be"), false);
  assert.equal(inject.includes('href="#faq">Cancellation Policy'), true);
  assert.equal(inject.includes("Select your dates</p>"), false);
  assert.equal(inject.includes("See cancellation policy and FAQ"), false);
  assert.equal(inject.includes(".bh302-meta{display:flex;flex-direction:column;gap:8px;padding:12px 16px 0;min-width:0}"), true);
  assert.equal(inject.includes("a.setAttribute('href','#faq')"), true);
  assert.equal(inject.includes("bh302-a-hint"), false);
  assert.equal(inject.includes("bh302-c-hint"), false);
  assert.equal(inject.includes("Fewer Adults"), true);
  assert.equal(inject.includes("More Children"), true);
});
