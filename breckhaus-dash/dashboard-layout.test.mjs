import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pricingDecision, holidayMark } from './compute.js';

const app = readFileSync(new URL('./public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('./public/style.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('./public/index.html', import.meta.url), 'utf8');

test('the page is one scroll with a pinned decision and no section tabs', () => {
  assert.match(app, /id="weekly"/);
  assert.match(app, /Weekly pricing and trends - Price recommendations/);
  assert.match(css, /h2\{[^}]*#e8b923/);
  assert.match(css, /h3\{[^}]*#f5c542/);
  assert.match(app, /Pace is behind the market/);
  assert.match(app, /Rates fell since yesterday/);
  assert.match(app, /\$\{year\}\s*<\/section>/);
  assert.match(app, /class="reclabel">Recommendation</);
  assert.match(app, /class="dstrip"/);
  assert.doesNotMatch(app, /SECS\.map\(\(\[id, t\]\) => `<a href="#\$\{id\}"/);
  assert.match(html, /id="cockpit"/);
});

test('holiday weeks get a gold box and cabins stay in the comp note', () => {
  assert.equal(holidayMark('2026-12-13'), 'Ullr Fest');
  assert.equal(holidayMark('2026-12-18'), 'Ullr Fest');
  assert.equal(holidayMark('2026-12-19'), 'Ullr Fest');
  assert.equal(holidayMark('2026-12-12'), null);
  assert.equal(holidayMark('2026-12-20'), 'Christmas');
  assert.equal(holidayMark('2026-12-25'), 'Christmas');
  assert.equal(holidayMark('2026-12-27'), 'New Year');
  assert.equal(holidayMark('2027-01-01'), 'New Year');
  assert.equal(holidayMark('2027-01-03'), null);
  assert.match(css, /\.calweek\.holweek\{[^}]*#e8b923/);
  assert.match(css, /\.calday\.hol\.st-booked\.p-abnb/);
  assert.match(css, /#1c1404/);
  assert.match(app, /class="calweek/);
  assert.match(app, /class="wkcal"/);
  assert.match(app, /Peak-Event Scorecard/);
  assert.match(app, /class="evgrid"/);
  assert.match(app, /class="yhrow"/);
  assert.match(app, /id="year-to-date"/);
  assert.match(app, /id="history"/);
  assert.match(css, /\.yhrow\{[^}]*display:flex/);
  assert.match(css, /\.yhrow #year-to-date\{flex:0 1 320px\}/);
  assert.doesNotMatch(app, /id="moves-today"/);
  assert.match(app, /id="alerts-today"/);
  assert.match(app, /Pace trailing the market/);
  assert.doesNotMatch(app, /<details/);
  assert.doesNotMatch(app, /How past suggestions earn trust/);
  assert.doesNotMatch(app, /Nights already checked/);
  assert.match(app, /Surgical Weekly Pricing Plan</);
  assert.doesNotMatch(app, /Self-Learning Loop/);
  assert.match(app, /surgicalCard\}\s*\$\{P\.calendar\(\)\}/);
  assert.match(css, /\.wkday\{[^}]*overflow-wrap:anywhere/);
  assert.match(app, /class="wklegend"/);
  assert.match(app, /wkkey raise/);
  assert.match(css, /\.wkday\.raise\{[^}]*#4ade80/);
  assert.match(css, /\.wkday\.lower\{[^}]*#fbbf24/);
  assert.match(app, /A cabin counts as a single-family residence/);
});

test('the decision follows weekend versus weekday occupancy', () => {
  assert.match(pricingDecision({ wknd: { occ: 70 }, mid: { occ: 50 } }), /Raise the weekend rate/);
  assert.match(pricingDecision({ wknd: { occ: 40 }, mid: { occ: 70 } }), /Ease the weekend rate/);
  assert.match(pricingDecision({ wknd: { occ: 50 }, mid: { occ: 48 } }), /Hold the weekend rate/);
});
