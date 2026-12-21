import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bookingsBrief } from './bookingsBrief.js';

const app = readFileSync(new URL('./public/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('./public/style.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('./public/index.html', import.meta.url), 'utf8');

const play = {
  moves: [{
    id: 'gap_bridge',
    name: 'Gap Bridge',
    chosen: true,
    line: 'Sat Dec 20: $800 to $680, and 2 more in the night plan.',
    carry: { how: 'Price that run so one stay can cover it.' },
  }],
  trend: { term: 'Breckenridge cabin', delta_pct: 12 },
};

test('a hole and a pace gap become one short call for the week and the next 60 days', () => {
  const brief = bookingsBrief({
    agent: play,
    gaps: { open30: 16, longest: { len: 4, from: 'Dec 20', to: 'Dec 23' }, weekends: ['Dec 26–27'] },
    pace: { 60: { cur_pct: 41, ly_pct: 55, gap_pts: -14 }, 30: { cur_pct: 38, ly_pct: 50, gap_pts: -12 } },
    wknd: { occ: 62 },
    mid: { open: 11 },
    trend: play.trend,
    direct: 9,
    directLy: 14,
    stats: {
      ytd: { revenue: 120000, occupancy: 48 },
      ly_ytd: { revenue: 150000, occupancy: 57 },
      on_books_next365: { revenue: 40000 },
    },
    snow: 6,
    events: [{ name: 'Christmas', days_out: 2, nights: 4, booked: 1, open: 3, status: 'PARTIAL', open_list: 900, mkt_3br_med: 820 }],
    rp: { occ: { me: 48, mkt3: 61 }, adr: { me: 640, mkt3: 510 } },
    compGap: 14,
    feeds: { bookings: true },
  });
  assert.equal(brief.horizons.length, 5);
  assert.match(brief.headline, /14 points behind/);
  assert.match(brief.horizons[0].call, /4 open nights/);
  assert.match(brief.horizons[0].action, /one stay can cover it/);
  assert.match(brief.horizons[1].action, /11 open midweek/);
  assert.match(brief.horizons[2].call, /Christmas/);
  assert.match(brief.horizons[3].call, /\$30,000 behind/);
  assert.match(brief.horizons[3].action, /Direct is 5 points behind/);
  assert.match(brief.horizons[4].call, /14% above/);
  assert.match(brief.horizons[1].evidence.join(' '), /41% booked, versus 55%/);
  assert.doesNotMatch(JSON.stringify(brief), /50% prior|6% ADR/);
});

test('an on-pace calendar holds the rate', () => {
  const brief = bookingsBrief({
    agent: play,
    gaps: { open30: 6 },
    pace: { 60: { cur_pct: 58, ly_pct: 56, gap_pts: 2 } },
    feeds: { bookings: true },
  });
  const month = brief.horizons.find((h) => h.id === 'month');
  assert.match(month.call, /within 2 points/);
  assert.match(month.action, /Hold the plan/);
});

test('a missing pace does not invent a gap', () => {
  const brief = bookingsBrief({
    agent: play,
    gaps: { open30: 8 },
    pace: null,
    feeds: { bookings: true },
  });
  const month = brief.horizons.find((h) => h.id === 'month');
  assert.match(month.evidence.join(' '), /not on this sync/);
  assert.doesNotMatch(month.call, /points/);
  assert.match(month.action, /do not invent a gap/);
});

test('the overview leads with the brief, and the night desk stays folded', () => {
  assert.match(app, /id="bookings-brief"/);
  assert.match(app, /briefHtml\(B\.brief\)/);
  assert.match(app, /<details class="deskfold">/);
  assert.match(app, /Other plays/);
  assert.match(css, /\.briefgrid\{display:grid/);
  assert.match(css, /@media \(min-width:760px\)\{\.briefgrid\{grid-template-columns:1fr 1fr\}\}/);
  assert.match(css, /\.deskfold>summary,.playmore>summary\{cursor:pointer;min-height:44px/);
  assert.match(html, /app\.js\?v=20261221a/);
  const top = app.slice(app.indexOf('top() {'), app.indexOf('calendar() {'));
  assert.ok(top.indexOf('briefHtml(B.brief)') < top.indexOf('agentCard(B.agent)'));
  assert.ok(top.indexOf('agentCard(B.agent)') < top.indexOf('revenueManagerHtml()'));
});
