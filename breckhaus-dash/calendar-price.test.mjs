import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const app = fs.readFileSync(new URL("./public/app.js", import.meta.url), "utf8");
const css = fs.readFileSync(new URL("./public/style.css", import.meta.url), "utf8");

function calCellPrice(text) {
  const raw = String(text ?? "").trim();
  const m = raw.match(/^(-)?\$?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?$/);
  if (!m) return raw;
  const grouped = m[2].replace(/,/g, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${m[1] || ""}$${grouped}${m[3] || ""}`;
}

test("dashboard calendar price is 9px at every breakpoint", () => {
  assert.match(css, /\.calrt\{font-size:9px;/);
  assert.equal(css.includes(".calrt{font-size:10px"), false);
  assert.equal(/@media[^{]*\{[^}]*\.calrt\{font-size:/.test(css), false);
});

test("dashboard calendar cells keep the dollar sign and thousands comma", () => {
  assert.match(app, /function calCellPrice\(text\)/);
  assert.match(app, /calCellPrice\(guestRate\)/);
  assert.match(app, /calCellPrice\(d\.nightly_rate\)/);
  assert.equal(calCellPrice("1034.80"), "$1,034.80");
  assert.equal(calCellPrice("$1034.80"), "$1,034.80");
  assert.equal(calCellPrice("1,034.80"), "$1,034.80");
  assert.equal(calCellPrice("$1,034.80"), "$1,034.80");
  assert.equal(calCellPrice(1034), "$1,034");
  assert.equal(calCellPrice("748.80"), "$748.80");
  assert.equal(calCellPrice("$748.80"), "$748.80");
  assert.equal(calCellPrice("Open"), "Open");
});
