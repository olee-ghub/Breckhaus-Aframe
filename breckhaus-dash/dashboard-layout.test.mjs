import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pricingDecision, holidayMark, marketTable } from './compute.js';
import { parseKestrelCalendarRows } from './sources.js';

const app = readFileSync(new URL('./public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('./public/style.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('./public/index.html', import.meta.url), 'utf8');

test('the page is one scroll with a pinned decision and no section tabs', () => {
  assert.match(app, /id="weekly"/);
  assert.match(app, /<h2>Pricing strategy<\/h2>/);
  assert.doesNotMatch(app, /Weekly pricing and trends/);
  assert.doesNotMatch(app, /Price recommendations/);
  assert.match(app, /col\('Year to date'/);
  assert.match(app, /<h2>Today<span class="alertcount">/);
  assert.match(css, /\.cockpit \.kcard h3\{[^}]*text-transform:none/);
  assert.match(css, /\.todayhead\{[^}]*margin:0 0 2px/);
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

test('a comp with no rate because it is booked is marked booked', () => {
  const parsed = parseKestrelCalendarRows([
    { id: '935637631065043600', type: 'calendar', nights_30: 30, available_30: 5 },
    { id: '935637631065043600', available: false, check_in: '2026-12-18' },
    { id: '48778155', type: 'calendar', nights_30: 30, available_30: 8 },
    { id: '48778155', available: true, check_in: '2026-12-18', price_nightly: 438 },
  ], [{ comp_id: '935637631065043600' }, { comp_id: '48778155' }], '2026-12-15');
  const creekside = parsed.find((r) => r.comp_id === '935637631065043600');
  const priced = parsed.find((r) => r.comp_id === '48778155');
  assert.equal(creekside.weekend_rate, null);
  assert.equal(creekside.booked_next30, 25);
  assert.equal(creekside.rates_booked, true);
  assert.equal(priced.rates_booked, false);
  assert.equal(priced.weekend_rate, 438);
  const table = marketTable({
    today: '2026-12-15',
    prices: [],
    idx: { nights: new Map() },
    comps: [
      { comp_id: '1', name: 'Foxtail Trail', status: 'active' },
      { comp_id: '2', name: 'Creekside Cabin', status: 'active' },
      { comp_id: '3', name: 'House of the Morning Sun', status: 'active' },
      { comp_id: '4', name: 'Family Adventure', status: 'active' },
    ],
    snaps: [
      { comp_id: '1', as_of: '2026-12-15', weekend_rate: null, avg30: null, avg60: null, booked_next30: 30 },
      { comp_id: '2', as_of: '2026-12-15', weekend_rate: null, avg30: null, avg60: null, booked_next30: 25 },
      { comp_id: '3', as_of: '2026-12-15', weekend_rate: null, avg30: null, avg60: null, booked_next30: 24 },
      { comp_id: '4', as_of: '2026-12-15', weekend_rate: null, avg30: null, avg60: null, booked_next30: 25 },
    ],
  });
  for (const name of ['Foxtail Trail', 'Creekside Cabin', 'House of the Morning Sun', 'Family Adventure']) {
    const row = table.find((r) => r.name === name);
    assert.equal(row.rates_booked, true, name);
    assert.equal(row.weekend, null, name);
  }
  assert.match(app, /const bookedCell = '<span class="lab">Booked<\/span>'/);
  assert.doesNotMatch(app, /Hospitable Checkout Mirror/);
});
