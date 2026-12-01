import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const worker = readFileSync(join(root, "breckhaus-basecamp-test.js"), "utf8");
const html = readFileSync(join(root, "../live-assets/index.html"), "utf8");

function evalFns() {
  const start = worker.indexOf("const FAQ_COLUMN_STYLE");
  const end = worker.indexOf("async function maybeRewriteHtml");
  assert.ok(start >= 0 && end > start);
  return new Function(worker.slice(start, end) + "\nreturn { balanceFaq, dedupeReviewTrack };")();
}

const { balanceFaq, dedupeReviewTrack } = evalFns();

test("pets FAQ entry is omitted and the cancellation body stays", () => {
  assert.equal(html.includes("Are pets allowed?"), false);
  assert.equal(
    html.includes("<strong>Full refund up to 45 days before check-in.</strong> 50% refund until 30 days out. Within 30 days, stays are non-refundable."),
    true
  );
  const withPets = html.replace(
    '<div class="faq-list">',
    `<div class="faq-list">
          <article class="faq-item">
            <h3>Are pets allowed?</h3>
            <p><strong>No pets allowed.</strong></p>
          </article>`
  );
  const next = balanceFaq(withPets);
  assert.equal(next.includes("Are pets allowed?"), false);
  assert.equal(next.includes("No pets allowed."), false);
  assert.equal(
    next.includes("<strong>Full refund up to 45 days before check-in.</strong> 50% refund until 30 days out. Within 30 days, stays are non-refundable."),
    true
  );
  assert.equal(next.includes('id="bh-faq-balance"'), true);
  assert.equal(next.includes("#faq .faq-list>.faq-item:nth-child(3){order:1"), true);
  assert.equal(next.includes("#faq .faq-list>.faq-item:nth-child(1){order:5"), true);
});

test("duplicate review slides collapse to one copy of each text", () => {
  const sample = `<div id="rc-track"><article class="review"><span class="review-date">July 2026</span><blockquote><p>We loved Kristine’s house.</p></blockquote></article>
<article class="review"><span class="review-date">July 2026</span><blockquote><p>We loved Kristine’s house.</p></blockquote></article>
<article class="review"><span class="review-date">August 2026</span><blockquote><p>Previous reviews sweetest toward this place.</p></blockquote></article>
</div><div class="rc-controls"></div>`;
  const next = dedupeReviewTrack(sample);
  assert.equal(next.match(/<article class="review">/g).length, 2);
  assert.equal(next.includes("We loved Kristine’s house."), true);
  assert.equal(next.includes("Previous reviews sweetest toward this place."), true);
});

test("four GoBreck events stay inside the 60-day filter and the cap of 8", () => {
  assert.equal(worker.includes("stampShift(today, 60)"), true);
  assert.equal(worker.includes("e.end && e.end < today"), true);
  assert.equal(worker.includes("inNextDays(e.start, today, horizon)"), true);
  assert.equal(worker.includes("var MAX_EVENTS = 8"), true);
  assert.equal(worker.includes("return out.slice(0, MAX_EVENTS)"), true);
  assert.equal(worker.includes("Opening Day"), false);
  for (const href of [
    "https://gobreck.com/event/lighting-breckenridge-race-santas/",
    "https://gobreck.com/event/ullr-fest/",
    "https://gobreck.com/event/new-years-eve-in-breckenridge/",
    "https://gobreck.com/event/international-snow-sculpture-championships/"
  ]) {
    assert.equal(worker.includes(href), true, href);
  }
  assert.equal(worker.includes("International Snow Sculpture Championships"), true);
});
