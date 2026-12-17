import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const src = readFileSync(new URL('./public/app.js', import.meta.url), 'utf8');
const helpers = src.slice(src.indexOf('const esc ='), src.indexOf('let B = null;'));
const fns = src.slice(src.indexOf('function pickBestComps'), src.indexOf('const P = {'));

function loadAdvisor() {
  const context = {
    console,
    Intl,
    document: { querySelector() { return null; } },
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(`${helpers}\nlet B = null;\n${fns}\nthis.__run = (b) => { B = b; return revenueManagerHtml(); };\nthis.__pick = pickBestComps;`, context);
  return context;
}

const { __run: run, __pick: pickBestComps } = loadAdvisor();

function row(name, weekend, extra = {}) {
  return { name, kind: 'comp', weekend, avg30: weekend, pending: false, ...extra };
}

test('pickBestComps keeps Breckhaus and the five closest priced comps', () => {
  const rows = [
    { name: 'Breckhaus', kind: 'me', weekend: 800, avg30: 700 },
    row('Far High', 1400),
    row('Near A', 820),
    row('Near B', 760),
    row('Pending Close', 810, { pending: true }),
    row('Near C', 900),
    row('Near D', 700),
    row('Near E', 850),
    row('Far Low', 400),
    row('Placeholder', 800, { kind: 'placeholder' }),
    row('Near F', 1000),
  ];
  const picked = pickBestComps(rows, 5);
  assert.equal(String(picked[0].name), 'Breckhaus');
  assert.equal(Array.from(picked).slice(1).map((r) => String(r.name)).join('|'), 'Near A|Near B|Near E|Near C|Near D');
  assert.equal(picked.some((r) => r.pending || r.kind === 'placeholder'), false);
});

test('pickBestComps falls back to pending comps when fewer than five are priced', () => {
  const rows = [
    { name: 'Breckhaus', kind: 'me', weekend: 800 },
    row('Only', 810),
    row('Wait A', null, { pending: true, weekend: null }),
    row('Wait B', null, { pending: true, weekend: null }),
  ];
  const picked = pickBestComps(rows, 5);
  assert.equal(Array.from(picked).map((r) => String(r.name)).join('|'), 'Breckhaus|Only|Wait A|Wait B');
});

const base = {
  sources: {},
  pl: null,
  pace_3yr: null,
  revops: {},
  surgical_pricing: null,
};

test('advisor shows volume winning when the high price is not filling', () => {
  const html = run({
    ...base,
    sources: { daily_sync: { stale: false, pace: { 30: { cur_pct: 18, ly_pct: 40 } } } },
    pnl: {
      winner: 'B',
      net_diff: 2400,
      recommendation: 'Lower weekdays.',
      fixed_per_empty_day: 90,
      break_even: { overtake_empty_nights: 4 },
      strategy_a: { rate: 900, booked_nights: 7, revenue: 6300, net: 800, empty_nights: 23 },
      strategy_b: { weekend_rate: 855, weekday_rate: 540, booked_nights: 13, revenue: 9200, net: 3200, empty_nights: 17 },
    },
    surgical_pricing: {
      plan: { top_moves: [{ action: 'lower', date_label: 'Tue Jan 6', current_rate: 700, suggested_rate: 540 }] },
      learning: {
        total_logged: 4,
        total_scored: 3,
        wins: 2,
        misses: 1,
        partials: 0,
        weights: [
          { label: 'Urgent Midweek Fill', scored_count: 3, hit_rate_pct: 67, weight_multiplier: 1.22 },
          { label: 'Weekend Rate Protection', scored_count: 0, hit_rate_pct: 50, weight_multiplier: 1 },
        ],
      },
    },
  });
  assert.match(html, /Hard line vs\. volume/);
  assert.match(html, /not filling the next 30 nights/);
  assert.match(html, /\$3,200/);
  assert.match(html, /\$800/);
  assert.match(html, /Nets more/);
  assert.match(html, /1\.22×/);
  assert.match(html, /next ranking/);
  assert.match(html, /Strictly read-only/);
  assert.match(html, /Tue Jan 6/);
});

test('advisor keeps the hold when it still nets more, and says the loop is waiting', () => {
  const html = run({
    ...base,
    pnl: {
      winner: 'A',
      net_diff: -500,
      recommendation: 'Hold the higher rate.',
      fixed_per_empty_day: 90,
      break_even: { overtake_empty_nights: 8 },
      strategy_a: { rate: 900, booked_nights: 7, revenue: 6300, net: 1800, empty_nights: 23 },
      strategy_b: { weekend_rate: 855, weekday_rate: 540, booked_nights: 13, revenue: 8000, net: 1300, empty_nights: 17 },
    },
    surgical_pricing: { plan: { top_moves: [] }, learning: { total_logged: 2, total_scored: 0, wins: 0, misses: 0, partials: 0, weights: [] } },
  });
  assert.match(html, /Holding the higher rate still nets more/);
  assert.match(html, /8 or fewer/);
  assert.match(html, /1\.00× until then/);
  assert.doesNotMatch(html, /not filling/);
});
