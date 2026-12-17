import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const src = readFileSync(new URL('./public/app.js', import.meta.url), 'utf8');
const helpers = src.slice(src.indexOf('const esc ='), src.indexOf('let B = null;'));
const tones = src.slice(src.indexOf('const TONE_LABEL'), src.indexOf('function revenueManagerHtml'));

function load() {
  const context = { console };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(`${helpers}\n${tones}\nthis.buildPriceTones = buildPriceTones;`, context);
  return context.buildPriceTones;
}

const buildPriceTones = load();

function day(date, extra = {}) {
  return { date, state: 'open', dow: 1, min_stay: 2, is_past: false, price: 800, ...extra };
}

test('booked and orphan beat a pricing move', () => {
  const days = [
    day('2026-12-20', { state: 'booked', dow: 0 }),
    day('2026-12-21', { dow: 1, min_stay: 3 }),
    day('2026-12-22', { state: 'booked', dow: 2 }),
    day('2026-12-23', { dow: 3 }),
  ];
  const nights = [
    { d: '2026-12-20', a: 'raise', rate: 900, sug: 1100 },
    { d: '2026-12-21', a: 'raise', rate: 900, sug: 1100 },
    { d: '2026-12-23', a: 'raise', rate: 900, sug: 1100, t: 'event_weather_surge' },
  ];
  const tones = buildPriceTones(days, nights, 525);
  assert.equal(tones.get('2026-12-20'), 'booked');
  assert.equal(tones.get('2026-12-21'), 'orphan');
  assert.equal(tones.get('2026-12-23'), 'raise');
});

test('lower splits into last-minute, competitor, near-floor, and generic', () => {
  const days = [
    day('2026-12-10'),
    day('2026-12-11'),
    day('2026-12-12'),
    day('2026-12-13'),
  ];
  const nights = [
    { d: '2026-12-10', a: 'lower', lead: 7, rate: 700, sug: 560 },
    { d: '2026-12-11', a: 'lower', lead: 30, t: 'comp_undercut_defend', rate: 700, sug: 640 },
    { d: '2026-12-12', a: 'lower', lead: 30, rate: 530, sug: 525 },
    { d: '2026-12-13', a: 'lower', lead: 30, rate: 700, sug: 600 },
  ];
  const tones = buildPriceTones(days, nights, 525);
  assert.equal(tones.get('2026-12-10'), 'lastmin');
  assert.equal(tones.get('2026-12-11'), 'comp');
  assert.equal(tones.get('2026-12-12'), 'low');
  assert.equal(tones.get('2026-12-13'), 'lower');
});

test('holds split weekend, weekday, min-stay, and peak', () => {
  const days = [
    day('2026-12-18', { dow: 5, min_stay: 2 }),
    day('2026-12-19', { dow: 6, min_stay: 4 }),
    day('2026-12-14', { dow: 1, min_stay: 2 }),
    day('2026-12-15', { dow: 2, min_stay: 2 }),
  ];
  const nights = [
    { d: '2026-12-18', a: 'hold', t: 'weekend_protect', wknd: true, rate: 900, sug: 900 },
    { d: '2026-12-19', a: 'hold', t: 'peak_event_hold', wknd: true, rate: 1100, sug: 1100 },
    { d: '2026-12-14', a: 'hold', t: 'leadtime_midweek_fill', wknd: false, rate: 600, sug: 600 },
    { d: '2026-12-15', a: 'hold', t: 'event_weather_surge', wknd: false, rate: 700, sug: 700 },
  ];
  const tones = buildPriceTones(days, nights, 525);
  assert.equal(tones.get('2026-12-18'), 'weekend');
  assert.equal(tones.get('2026-12-19'), 'minstay');
  assert.equal(tones.get('2026-12-14'), 'weekday');
  assert.equal(tones.get('2026-12-15'), 'hold');
});
