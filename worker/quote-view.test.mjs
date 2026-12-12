import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  bookingCalendarDays,
  decimalToCents,
  formatUsdFromCents,
  quoteAddsUp,
  quoteView
} from "./quote-view.js";

const worker = fs.readFileSync(new URL("./breckhaus-basecamp-test.js", import.meta.url), "utf8");
const source = fs.readFileSync(new URL("./quote-view.js", import.meta.url), "utf8");
const fixture = (name) => JSON.parse(fs.readFileSync(new URL("./fixtures/" + name, import.meta.url), "utf8"));
const inject = JSON.parse(worker.match(/const V303_RESERVE_INJECT = ("(?:\\.|[^"\\])*");/)[1]);
const JAN = { checkin: "2027-01-02", checkout: "2027-01-05", adults: 2, children: 0 };

function fn(text, name, indent) {
  const re = new RegExp(`function ${name}\\([\\s\\S]*?\\n${indent}\\}`);
  const m = text.match(re);
  assert.ok(m, name + " is missing");
  return indent ? m[0].replace(new RegExp(`^${indent}`, "gm"), "") : m[0];
}

test("worker keeps the same pricing rules as quote-view.js", () => {
  const inlined = source.slice(source.indexOf("function formatUsdFromCents"), source.indexOf("\nexport {")).trim();
  assert.ok(worker.includes(inlined));
  for (const name of ["formatUsdFromCents", "quoteAddsUp"]) {
    assert.equal(fn(inject, name, "  "), fn(source, name, ""), name + " in the Reserve dialog must match quote-view.js");
  }
});

test("money helpers", () => {
  assert.equal(formatUsdFromCents(19800), "$198.00");
  assert.equal(formatUsdFromCents(265614), "$2,656.14");
  assert.equal(formatUsdFromCents(-122288), "-$1,222.88");
  assert.equal(decimalToCents("1248.00"), 124800);
  assert.equal(decimalToCents("826.8"), 82680);
  assert.equal(decimalToCents("12.345"), null);
});

test("Jan 2-5 quote renders Hospitable's checkout rows", () => {
  const view = quoteView(fixture("quote-2027-01-02.json"), JAN);
  assert.deepEqual(view.rows.map((r) => [r.label, r.amount]), [
    ["$936.00 x 3 nights", "$2,808.00"],
    ["Cleaning fee", "$450.00"],
    ["Service fee", "$130.32"],
    ["Estimated taxes", "$272.88"]
  ]);
  assert.deepEqual(view.total, { label: "Total", amount: "$3,661.20", cents: 366120 });
  assert.deepEqual(view.deposit, { label: "+ Refundable security deposit", amount: "$1,000.00", cents: 100000 });
  assert.deepEqual(view.nightly.map((n) => n.amount), ["$1,248.00", "$780.00", "$780.00"]);
  assert.equal(quoteAddsUp(view), true);
});

test("weekly discount is subtracted and the rows still equal the total", () => {
  const q = fixture("quote-2027-02-01-weekly-discount.json");
  const view = quoteView(q, { checkin: "2027-02-01", checkout: "2027-02-28", adults: 2, children: 0 });
  assert.ok(view, "discounted quote must render");
  const discount = view.rows.find((r) => r.label === "Weekly discount");
  assert.equal(discount.amount, "-$1,222.88");
  assert.equal(view.total.amount, q.data.total.formatted_string);
  assert.equal(quoteAddsUp(view), true);
});

test("any mismatch refuses the quote", () => {
  const base = () => fixture("quote-2027-01-02.json");

  const wrongTotal = base();
  wrongTotal.data.total.amount = "366100";
  wrongTotal.data.total.formatted_string = "$3,661.00";
  assert.equal(quoteView(wrongTotal, JAN), null);

  const textDisagrees = base();
  textDisagrees.data.fees.cleaning_fee.value.formatted_string = "$400.00";
  assert.equal(quoteView(textDisagrees, JAN), null);

  const nightsDisagree = base();
  nightsDisagree.data.nightly_breakdown["2027-01-02"] = "1200.00";
  assert.equal(quoteView(nightsDisagree, JAN), null);

  assert.equal(quoteView(base(), { ...JAN, adults: 3 }), null);
  assert.equal(quoteView(base(), { ...JAN, checkout: "2027-01-06" }), null);

  const view = quoteView(base(), JAN);
  view.rows[1] = { ...view.rows[1], cents: 40000, amount: "$400.00" };
  assert.equal(quoteAddsUp(view), false);
});

test("booking calendar days carry Hospitable's guest prices and rules", () => {
  const raw = fixture("booking-calendar-2027-01.json");
  const days = bookingCalendarDays(raw, ["2027-01-01", "2027-01-02", "2027-01-03", "2026-12-31"]);
  assert.deepEqual(days[0], {
    date: "2027-01-01", available: true, reason: "AVAILABLE", min_stay: 3,
    closed_for_checkin: true, closed_for_checkout: true,
    price: { amount: 150800, formatted: "$1,508.00" }
  });
  assert.equal(days[1].price.formatted, "$1,248.00");
  assert.equal(days[2].price.formatted, "$780.00");
  assert.equal(days[3].available, false);
  assert.equal(days[3].price, null);
});

test("prices are never cached on our side", () => {
  const avail = worker.slice(worker.indexOf("async function handleAvailability"), worker.indexOf("async function handleQuote"));
  const quote = worker.slice(worker.indexOf("async function handleQuote"), worker.indexOf("async function handleBookLive"));
  for (const handler of [avail, quote]) {
    assert.equal(handler.includes("caches.default"), false);
    assert.equal(/max-age=[1-9]/.test(handler), false);
  }
  assert.match(avail, /bookings\/api\/widget\/properties\/" \+ HOSPITABLE_PROPERTY_UUID \+ "\/calendar/);
  assert.match(quote, /hospitableQuoteRequest\(checkin, checkout, adults, children\)/);
  assert.match(quote, /quoteView\(body, \{/);
  assert.match(worker, /fetchWithTimeout\("https:\/\/api\.hospitable\.com\/bookings\/api\/properties\/" \+ HOSPITABLE_LISTING_ID \+ "\/quote"/);
  assert.equal(worker.includes("AVAILABILITY_CACHE_SECONDS"), false);
  assert.equal(inject.includes("api.hospitable.com"), false, "the dialog must price through /api/quote, not a second source");
  assert.match(inject, /cache:'no-store'/);
  assert.equal(/\$1,000|100000|1248|936/.test(inject), false, "no hardcoded amounts in the dialog");
});

test("Reserve calendar prices are 10% smaller and keep $1,034.80 at every width", () => {
  const css = worker.match(/const V308_RESERVE_LEGIBLE = ("(?:\\.|[^"\\])*");/);
  assert.ok(css, "legibility stylesheet is missing");
  const sheet = JSON.parse(css[1]);
  const priceSizes = [...sheet.matchAll(/\.bh302-price\{[^}]*font-size:\s*([\d.]+)px/g)].map((m) => Number(m[1]));
  assert.deepEqual(priceSizes, [12.6, 12.6, 12.15, 11.25, 13.5, 12.6]);
  const other = sheet.replace(/\.bh302-price\{[^}]*\}/g, "");
  const sizes = [...other.matchAll(/font-size:\s*([\d.]+)px/g)].map((m) => Number(m[1]));
  assert.ok(sizes.length > 5);
  const below = sizes.filter((px) => px < 14);
  assert.deepEqual(below, [12], "only the existing min-stay label sits under 14px");
  assert.equal(sheet.includes("bh302-cur{display:none"), false);
  assert.match(inject, /var start=phone \? 12\.6 : \(narrow \? 13\.5 : 12\.6\)/);
  assert.match(inject, /var floor=phone \? 9\.9 : \(narrow \? 10\.8 : 9\.9\)/);
  assert.match(inject, /var next=amt\.getAttribute\('data-full'\)/);
  assert.equal(inject.includes("data-compact"), false);
  assert.equal(inject.includes("data-plain"), false);
  const fn = inject.slice(inject.indexOf("function formatUsdFromCents"), inject.indexOf("function quoteAddsUp"));
  const price = inject.slice(inject.indexOf("function priceHtml"), inject.indexOf("function nightCents"));
  const formatUsdFromCents = new Function(`${fn} return formatUsdFromCents;`)();
  const priceHtml = new Function(`var formatUsdFromCents=${formatUsdFromCents.toString()}; ${price} return priceHtml;`)();
  const four = priceHtml(103480);
  const three = priceHtml(74880);
  assert.match(four, /\$1,\u2060034\.\u206080/);
  assert.match(three, /\$748\.\u206080/);
  assert.equal(four.includes("data-full"), true);
});

test("Reserve dialog preconnects and prefetches the prepared Hospitable checkout URL", () => {
  assert.match(inject, /'preconnect','https:\/\/booking\.hospitable\.com'/);
  assert.match(inject, /'dns-prefetch','https:\/\/booking\.hospitable\.com'/);
  assert.match(inject, /'preconnect','https:\/\/cdn\.fonts\.net'/);
  assert.match(inject, /rel='prefetch'.*as='document'/);
  assert.match(inject, /type='speculationrules'/);
  assert.match(inject, /eagerness:'immediate'/);
  assert.match(inject, /window\.navigation\.navigate/);
  assert.match(inject, /speculateCheckout/);
  assert.match(inject, /getMemoQuote/);
  assert.match(inject, /refreshQuote\(false, true\)/);
  assert.match(inject, /clearPreparedCheckout\(\)/);
  assert.match(inject, /if\(quote\.timer && quote\.key===key\)/);
  assert.equal(/Getting the live price/i.test(inject), false, "quote fetch should run silently with no loading copy");
});

test("Reserve dialog and dashboard show a subtle aria-busy progress bar with zero loading text", () => {
  const legible = JSON.parse(worker.match(/const V308_RESERVE_LEGIBLE = ("(?:\\.|[^"\\])*");/)[1]);
  assert.match(legible, /@keyframes bh302-qbar/);
  assert.match(legible, /\.bh302-quote\[aria-busy="true"\]::before/);
  assert.match(inject, /el\.hidden=false;\s*el\.setAttribute\('aria-busy','true'\)/);
  assert.equal(/Getting the live price/i.test(inject), false);

  const dashCss = fs.readFileSync(new URL("../breckhaus-dash/public/style.css", import.meta.url), "utf8");
  const dashJs = fs.readFileSync(new URL("../breckhaus-dash/public/app.js", import.meta.url), "utf8");
  assert.match(dashCss, /@keyframes calqbar/);
  assert.match(dashCss, /\.calqbox\[aria-busy="true"\]::before/);
  assert.match(dashJs, /id="cal-quote-box"\$\{CAL_QUOTE\.state === 'loading' \? ' aria-busy="true"' : ''\}/);
  assert.equal(/Loading live Hospitable checkout quote/i.test(dashJs), false);
});
