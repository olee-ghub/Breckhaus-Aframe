import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const worker = readFileSync(join(root, "breckhaus-basecamp-test.js"), "utf8");
const html = readFileSync(join(root, "../live-assets/index.html"), "utf8");

function reviewObject() {
  const start = worker.indexOf("const GUEST_REVIEW_JSON = ");
  const end = worker.indexOf("\nfunction ensureGuestReviewSchema");
  assert.ok(start >= 0 && end > start);
  return new Function(worker.slice(start, end) + "\nreturn GUEST_REVIEW_JSON;")();
}

function visibleReviews(source) {
  const secStart = source.indexOf('<section class="section reviews"');
  const sec = source.slice(secStart, source.indexOf("</section>", secStart));
  return [...sec.matchAll(/<article class="review">([\s\S]*?)<\/article>/g)].map((m) => {
    const article = m[1];
    const stars = article.match(/aria-label="(\d+) out of (\d+) stars"/);
    const quote = article.match(/<blockquote>([\s\S]*?)<\/blockquote>/)[1];
    const body = [...quote.matchAll(/<p>([\s\S]*?)<\/p>/g)]
      .map((p) => p[1].replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").trim())
      .join("\n\n");
    return { rating: Number(stars[1]), best: Number(stars[2]), body };
  });
}

test("guest review schema matches the visible reviews and names nobody", () => {
  const data = reviewObject();
  const visible = visibleReviews(html);
  assert.equal(visible.length, 9);
  assert.equal(data["@type"], "LodgingBusiness");
  assert.equal(data.aggregateRating.ratingValue, 5);
  assert.equal(data.aggregateRating.bestRating, 5);
  assert.equal(data.review.length, 9);
  assert.equal(data.aggregateRating.ratingCount, 9);
  assert.equal(data.aggregateRating.reviewCount, 9);
  assert.equal(new Set(data.review.map((review) => review.reviewBody)).size, data.review.length);
  assert.deepEqual(data.review.map((review) => review.datePublished), [
    "2026-07",
    "2025-12",
    "2026-06",
    "2026-03",
    "2026-01",
    "2025-05",
    "2026-10",
    "2026-07",
    "2026-08"
  ]);
  assert.equal(JSON.stringify(data).includes("pots and pans"), true);
  assert.equal(JSON.stringify(data).includes("pits and pans"), false);
  assert.equal(JSON.stringify(data).includes("price"), false);
  assert.equal(data.review.length, visible.length);
  visible.forEach((item, i) => {
    assert.equal(item.rating, 5);
    assert.equal(item.best, 5);
    assert.equal(data.review[i].reviewRating.ratingValue, item.rating);
    assert.equal(data.review[i].reviewRating.bestRating, item.best);
    assert.equal(data.review[i].reviewBody, item.body);
    assert.equal(Object.hasOwn(data.review[i], "author"), false);
  });
});

test("review schema sits beside the VacationRental draft", () => {
  const draftStart = html.indexOf("<!-- AI-layer DRAFT");
  const draftScript = html.indexOf('<script type="application/ld+json">', draftStart);
  const draftEnd = html.indexOf("</script>", draftScript);
  const reviewAt = html.indexOf('id="bh-guest-review-schema"');
  const draft = html.slice(draftScript, draftEnd);
  assert.match(html, /owner review pending/);
  assert.match(draft, /"@type": "VacationRental"/);
  assert.equal(draft.includes('"@type": "Review"'), false);
  assert.equal(draft.includes("aggregateRating"), false);
  assert.ok(reviewAt > draftEnd);
});
