import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cockpitPolicy, MOVES } from './agentPolicy.js';

const app = readFileSync(new URL('./public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('./public/style.css', import.meta.url), 'utf8');

const night = (over) => ({
  stay_date: '2026-12-20',
  date_label: 'Sat Dec 20',
  action: 'hold',
  strategy_tag: 'weekend_protect',
  current_rate: 800,
  suggested_rate: 800,
  mkt_median: 700,
  snow_in: 0,
  ...over,
});

test('snow and a weather raise surface Powder Surge', () => {
  const play = cockpitPolicy({
    plan: {
      raise_count: 2,
      lower_count: 0,
      active_drivers: { snow_10d_in: 8 },
      top_moves: [night({ action: 'raise', strategy_tag: 'event_weather_surge', snow_in: 6, suggested_rate: 900, date_label: 'Fri Dec 19' })],
    },
    gaps: { open30: 4 },
    wkndOcc: 40,
  });
  assert.equal(play.chosen_id, 'powder_surge');
  assert.equal(play.moves.filter((m) => m.chosen).length, 1);
  assert.equal(play.carry.from, 'Retail');
  assert.match(play.note, /Airbnb, Vrbo, or direct/);
});

test('a multi-night hole surfaces Gap Bridge ahead of a blanket discount', () => {
  const play = cockpitPolicy({
    plan: {
      raise_count: 0,
      lower_count: 2,
      active_drivers: { snow_10d_in: 0 },
      top_moves: [night({ action: 'lower', strategy_tag: 'leadtime_midweek_fill', suggested_rate: 640, date_label: 'Tue Dec 22' })],
    },
    gaps: { open30: 10, longest: { len: 4, from: 'Dec 21', to: 'Dec 24' } },
    wkndOcc: 30,
  });
  assert.equal(play.chosen_id, 'gap_bridge');
  assert.match(play.weighed.find((w) => w.k === 'Demand gaps').text, /4 open nights/);
});

test('a falling search trend and a high shelf price weigh the fill and the direct offer', () => {
  const play = cockpitPolicy({
    plan: {
      raise_count: 0,
      lower_count: 1,
      active_drivers: { snow_10d_in: 0 },
      top_moves: [night({
        action: 'lower',
        strategy_tag: 'comp_undercut_defend',
        current_rate: 900,
        suggested_rate: 780,
        mkt_median: 700,
      })],
    },
    gaps: { open30: 6 },
    trends: { summary: [{ term: 'Breckenridge cabin', delta_pct: -15 }] },
    directShare: 8,
    wkndOcc: 35,
  });
  assert.equal(play.chosen_id, 'direct_flash');
  assert.match(play.weighed.find((w) => w.k === 'Search trends').text, /down 15%/);
  assert.match(play.weighed.find((w) => w.k === 'Competitor pricing').text, /above/);
});

test('rejecting the surfaced play falls through to the next one', () => {
  const input = {
    plan: {
      raise_count: 1,
      lower_count: 0,
      active_drivers: { snow_10d_in: 9 },
      top_moves: [night({ action: 'raise', strategy_tag: 'event_weather_surge', snow_in: 5, suggested_rate: 880 })],
    },
    gaps: { open30: 2 },
  };
  assert.equal(cockpitPolicy(input).chosen_id, 'powder_surge');
  const rejected = cockpitPolicy({ ...input, choice: { move_id: 'powder_surge', choice: 'reject' } });
  assert.notEqual(rejected.chosen_id, 'powder_surge');
});

test('a missing feed is named, and no percent is invented for it', () => {
  const play = cockpitPolicy({
    plan: { raise_count: 0, lower_count: 0, top_moves: [] },
    gaps: {},
    feeds: {
      hospitable: true,
      pricelabs_rates: true,
      pricelabs_market: true,
      weather: true,
      comps: true,
      trends: false,
      bookings: true,
    },
  });
  assert.equal(play.needs.length, 1);
  assert.equal(play.needs[0].id, 'trends');
  assert.match(play.needs[0].text, /Google Trends/);
  assert.equal(play.weighed.find((w) => w.k === 'Search trends').text, 'Not on this sync.');
  assert.doesNotMatch(play.weighed.find((w) => w.k === 'Search trends').text, /\d/);
});

test('the play is on Today and the controls fit a phone, a tablet, and a desktop', () => {
  assert.deepEqual(MOVES.map((m) => m.name), ['Hold Firm', 'Powder Surge', 'Scarcity Surge', 'Tactical Fill', 'Gap Bridge', 'Direct Flash Drop']);
  assert.match(app, /id="agent-play"/);
  assert.match(app, /data-agent="approve"/);
  assert.match(app, /data-agent="edit"/);
  assert.match(app, /data-agent="reject"/);
  assert.match(app, /agentCard\(B\.agent\)/);
  assert.match(css, /\.agentmoves,\.agentweigh\{display:grid/);
  assert.match(css, /@media \(min-width:760px\)\{\s*\.agentweigh\{grid-template-columns:repeat\(3/);
  assert.match(css, /@media \(min-width:1120px\)\{\.agentmoves\{grid-template-columns:repeat\(3/);
  assert.match(css, /\.agentact \.btn\{min-height:44px/);
  const card = app.slice(app.indexOf('function agentCard'), app.indexOf('const P ='));
  assert.doesNotMatch(card, /Self-Learning Loop/);
  assert.doesNotMatch(card, /FEATURE_KV/);
  assert.doesNotMatch(card, /\+\d+%/);
});
