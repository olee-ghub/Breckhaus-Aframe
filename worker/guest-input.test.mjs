import assert from "node:assert/strict";
import test from "node:test";
import {
  HOUSE_SLEEPS,
  QUOTE_LIMIT,
  QUOTE_PERIOD_SECONDS,
  escapeHtml,
  parseGuestCount,
  parseStayDate,
  sanitizeContact
} from "./guest-input.mjs";

test("quote limit is 15 requests per 60 seconds", () => {
  assert.equal(QUOTE_LIMIT, 15);
  assert.equal(QUOTE_PERIOD_SECONDS, 60);
  assert.equal(HOUSE_SLEEPS, 8);
});

test("escapeHtml encodes markup characters", () => {
  assert.equal(escapeHtml(`Tom & Jerry <script>alert("x")</script>`), "Tom &amp; Jerry &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
  assert.equal(escapeHtml("O'Brien"), "O&#39;Brien");
});

test("stay dates accept real calendar days and reject everything else", () => {
  assert.equal(parseStayDate("2026-12-14"), "2026-12-14");
  assert.equal(parseStayDate("2026-02-29"), null);
  assert.equal(parseStayDate("2024-02-29"), "2024-02-29");
  assert.equal(parseStayDate("2026-13-01"), null);
  assert.equal(parseStayDate("14/12/2026"), null);
  assert.equal(parseStayDate("2026-12-14<script>"), null);
  assert.equal(parseStayDate(" 2026-12-14"), null);
});

test("guest counts keep whole numbers inside the house size", () => {
  assert.deepEqual(parseGuestCount(null, 1, 8, 2), { ok: true, value: 2 });
  assert.deepEqual(parseGuestCount("", 0, 8, 0), { ok: true, value: 0 });
  assert.deepEqual(parseGuestCount("2", 1, 8, 2), { ok: true, value: 2 });
  assert.deepEqual(parseGuestCount("8", 1, 8, 2), { ok: true, value: 8 });
  assert.equal(parseGuestCount("0", 1, 8, 2).ok, false);
  assert.equal(parseGuestCount("9", 1, 8, 2).ok, false);
  assert.equal(parseGuestCount("2abc", 1, 8, 2).ok, false);
  assert.equal(parseGuestCount("2.5", 1, 8, 2).ok, false);
  assert.equal(parseGuestCount("+2", 1, 8, 2).ok, false);
});

test("contact fields keep legitimate names, emails, and notes", () => {
  const ok = sanitizeContact({
    name: "José O'Brien-Smith, Jr.",
    email: "guest+stay@example.co.uk",
    message: "We'll arrive around 4:30 p.m. on 2026-12-14 — party of 4. Cost for New Year's? 🎿"
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.name, "José O'Brien-Smith, Jr.");
  assert.equal(ok.email, "guest+stay@example.co.uk");
  assert.equal(ok.escaped.email, "guest+stay@example.co.uk");
  assert.match(ok.escaped.message, /4:30 p\.m\./);
  assert.match(ok.escaped.message, /2026-12-14/);
  assert.match(ok.escaped.message, /New Year&#39;s/);
});

test("contact fields reject markup and unexpected characters", () => {
  assert.equal(sanitizeContact({ name: "<script>", email: "a@b.co", message: "Hello there" }).error, "invalid_name");
  assert.equal(sanitizeContact({ name: "Ann", email: "a@b.co", message: "Hello <b>there</b>" }).error, "invalid_message");
  assert.equal(sanitizeContact({ name: "Ann", email: "not-an-email", message: "Hello there" }).error, "invalid_email");
  assert.equal(sanitizeContact({ name: "Ann", email: "a<b>@b.co", message: "Hello there" }).error, "invalid_email");
  assert.equal(sanitizeContact({ name: "Ann\nLee", email: "a@b.co", message: "Hello there" }).error, "invalid_name");
  assert.equal(sanitizeContact({ name: "Ann", email: "a@b.co", message: "Hello", website: "spam" }).error, "bad_request");
});
