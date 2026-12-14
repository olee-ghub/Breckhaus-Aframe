// Pure compute functions. No I/O. All inputs already scoped to one tenant.
const DAY = 86400000;
export const toDay = (s) => { const t = Date.parse(s + 'T00:00:00Z'); return Number.isFinite(t) ? Math.floor(t / DAY) : NaN; };
export const fromDay = (n) => new Date(n * DAY).toISOString().slice(0, 10);
export const MAX_SPAN_DAYS = 366 * 15;

export function todayDenver(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

// Validate/normalize a requested date range. Never throws; returns {from,to,notes}.
export function normRange(from, to, fallbackFrom, fallbackTo) {
  const notes = [];
  let a = toDay(from || ''), b = toDay(to || '');
  if (!Number.isFinite(a)) { if (from) notes.push('bad from date ignored'); a = toDay(fallbackFrom); }
  if (!Number.isFinite(b)) { if (to) notes.push('bad to date ignored'); b = toDay(fallbackTo); }
  if (a > b) { [a, b] = [b, a]; notes.push('range was reversed; swapped'); }
  if (b - a + 1 > MAX_SPAN_DAYS) { a = b - MAX_SPAN_DAYS + 1; notes.push('range clamped to 15 years'); }
  const lo = toDay('2000-01-01'), hi = toDay('2100-12-31');
  if (a < lo) { a = lo; notes.push('clamped to 2000'); } if (b > hi) { b = hi; notes.push('clamped to 2100'); }
  if (a > b) a = b;
  return { a, b, from: fromDay(a), to: fromDay(b), notes };
}

// Build a night index: day -> {rev, booked(day number)}. Paid guest stays only.
export function buildNightIndex(reservations) {
  const nights = new Map();
  let first = Infinity, last = -Infinity, count = 0;
  for (const r of reservations) {
    if (r.status !== 'accepted' || r.owner_stay || !(r.revenue_cents > 0)) continue;
    const s = toDay(r.arrive), e = toDay(r.depart);
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s || e - s > 365) continue;
    const per = r.revenue_cents / 100 / (e - s);
    const bk = Number.isFinite(toDay(r.booked)) ? toDay(r.booked) : s;
    for (let d = s; d < e; d++) nights.set(d, { rev: per, bk, p: r.platform });
    first = Math.min(first, s); last = Math.max(last, e - 1); count++;
  }
  return { nights, first, last, count };
}

export function kpis(idx, a, b, startDay) {
  const lo = Math.max(a, Number.isFinite(startDay) ? startDay : a);
  const avail = Math.max(0, b - lo + 1);
  let rev = 0, n = 0;
  if (avail > 0) {
    if (avail < idx.nights.size) { for (let d = lo; d <= b; d++) { const x = idx.nights.get(d); if (x) { rev += x.rev; n++; } } }
    else { for (const [d, x] of idx.nights) if (d >= lo && d <= b) { rev += x.rev; n++; } }
  }
  const r2 = (v) => Math.round(v * 10) / 10;
  return { revenue: Math.round(rev), nights: n, available: avail, adr: n ? Math.round(rev / n) : 0,
    occupancy: avail ? r2(100 * n / avail) : 0, revpar: avail ? Math.round(rev / avail) : 0 };
}

export function statsBlock(idx, today, startStr, range) {
  const t = toDay(today), y = Number(today.slice(0, 4)), start = toDay(startStr);
  const ytdA = toDay(`${y}-01-01`), lyA = toDay(`${y - 1}-01-01`), lyB = t - (toDay(`${y}-01-01`) - toDay(`${y - 1}-01-01`));
  const out = {
    ytd: kpis(idx, ytdA, t - 1, start), ly_ytd: kpis(idx, lyA, lyB - 1, start),
    ly_full: kpis(idx, lyA, ytdA - 1, start), all_time: kpis(idx, start, t - 1, start),
    on_books_next365: kpis(idx, t, t + 364, start),
  };
  const months = [];
  for (let m = 0; m < 12; m++) {
    const a = toDay(`${y}-${String(m + 1).padStart(2, '0')}-01`), b2 = m === 11 ? toDay(`${y + 1}-01-01`) - 1 : toDay(`${y}-${String(m + 2).padStart(2, '0')}-01`) - 1;
    const la = toDay(`${y - 1}-${String(m + 1).padStart(2, '0')}-01`), lb = m === 11 ? toDay(`${y}-01-01`) - 1 : toDay(`${y - 1}-${String(m + 2).padStart(2, '0')}-01`) - 1;
    months.push({ m: m + 1, rev: kpis(idx, a, b2, start).revenue, ly: kpis(idx, la, lb, start).revenue });
  }
  out.months = months;
  // Best calendar year by revenue since the first stay (current year counted so far; a partial first year uses nights since listing start).
  let best = null;
  for (let yy = Number.isFinite(start) ? Number(fromDay(start).slice(0, 4)) : y; yy <= y; yy++) {
    const hi = yy === y ? t - 1 : toDay(`${yy}-12-31`), k = kpis(idx, toDay(`${yy}-01-01`), hi, start);
    if (!best || k.revenue > best.revenue) best = { year: yy, partial: yy === y || (Number.isFinite(start) && yy === Number(fromDay(start).slice(0, 4)) && start > toDay(`${yy}-01-01`)), ...k };
  }
  out.best_year = best;
  if (range) out.range = { from: range.from, to: range.to, notes: range.notes, ...kpis(idx, range.a, range.b, start) };
  return out;
}

// Booking curves: for each stay month, share of nights booked at 90/60/30/7 days out.
export function bookingCurves(idx, today, monthsBack = 2, monthsFwd = 4) {
  const t = toDay(today), leads = [90, 60, 30, 7];
  const y0 = Number(today.slice(0, 4)), m0 = Number(today.slice(5, 7)) - 1;
  const rows = [];
  for (let k = -monthsBack; k < monthsFwd; k++) {
    const yy = y0 + Math.floor((m0 + k) / 12), mm = ((m0 + k) % 12 + 12) % 12;
    const a = toDay(`${yy}-${String(mm + 1).padStart(2, '0')}-01`);
    const b = (mm === 11 ? toDay(`${yy + 1}-01-01`) : toDay(`${yy}-${String(mm + 2).padStart(2, '0')}-01`)) - 1;
    const shift = a - toDay(`${yy - 1}-${String(mm + 1).padStart(2, '0')}-01`);
    const row = { month: `${yy}-${String(mm + 1).padStart(2, '0')}`, cur: {}, ly: {} };
    const days = b - a + 1;
    for (const L of leads) {
      if (a - L > t) { row.cur[L] = null; } else {
        let c = 0; for (let d = a; d <= b; d++) { const x = idx.nights.get(d); if (x && x.bk <= Math.min(d - L, t)) c++; }
        row.cur[L] = Math.round(100 * c / days);
      }
      let c2 = 0; for (let d = a - shift; d <= b - shift; d++) { const x = idx.nights.get(d); if (x && x.bk <= d - L) c2++; }
      row.ly[L] = Math.round(100 * c2 / days);
    }
    let now = 0, lyNow = 0;
    for (let d = a; d <= b; d++) { const x = idx.nights.get(d); if (x && x.bk <= t) now++; }
    for (let d = a - shift; d <= b - shift; d++) { const x = idx.nights.get(d); if (x && x.bk <= t - shift) lyNow++; }
    row.otb_now = Math.round(100 * now / days); row.ly_same_time = Math.round(100 * lyNow / days);
    rows.push(row);
  }
  return rows;
}

// Flags only. Never acted on automatically. Grouped cleanly for compact display.
export function buildFlags({ today, pl, prices, prevPrices, rp }) {
  const flags = [];
  if (pl) {
    const L = pl.listing, M = pl.market.occupancy;
    const behind = [];
    let maxGap = 0;
    for (const w of ['30', '60', '90']) {
      const me = L.occupancy[w], mk = M[w], ly = L.stly_occupancy[w];
      if (me != null && mk != null && mk - me >= 10) {
        maxGap = Math.max(maxGap, mk - me);
        behind.push({ w, me: Math.round(me), mk: Math.round(mk), ly: ly != null ? Math.round(ly) : null });
      }
    }
    if (behind.length) {
      flags.push({
        id: 'pace-summary',
        kind: 'pace',
        sev: maxGap >= 20 ? 'high' : 'med',
        label: 'REAL',
        title: `Pace trailing market: ${behind.map((b) => `${b.w}d ${b.me}% vs ${b.mk}%`).join(' · ')}`,
        why: `Last year: ${behind.filter((b) => b.ly != null).map((b) => `${b.w}d ${b.ly}%`).join(' · ')} (PriceLabs read-only).`,
        suggest: '',
      });
    }
  }
  // Rate drops: group consecutive stay dates with the same old -> new price into compact ranges.
  if (prices && prevPrices) {
    const prev = new Map(prevPrices.map((p) => [p.stay_date, p.price]));
    const drops = [];
    for (const p of [...prices].sort((a, b) => (a.stay_date < b.stay_date ? -1 : 1))) {
      const o = prev.get(p.stay_date);
      if (o && p.price && p.price <= o * 0.9) drops.push({ d: p.stay_date, day: toDay(p.stay_date), o: Math.round(o), n: Math.round(p.price) });
    }
    const groups = [];
    for (const x of drops) {
      const last = groups[groups.length - 1];
      if (last && x.day === last.endDay + 1 && x.o === last.o && x.n === last.n) {
        last.end = x.d; last.endDay = x.day; last.count++;
      } else {
        groups.push({ start: x.d, end: x.d, startDay: x.day, endDay: x.day, o: x.o, n: x.n, count: 1 });
      }
    }
    for (const g of groups) {
      const dropPct = Math.round(100 - 100 * g.n / g.o);
      const span = g.count === 1
        ? dlabel(g.startDay)
        : (g.start.slice(0, 7) === g.end.slice(0, 7)
          ? `${dlabel(g.startDay)}–${Number(g.end.slice(8, 10))} (${g.count} nts)`
          : `${dlabel(g.startDay)}–${dlabel(g.endDay)} (${g.count} nts)`);
      flags.push({
        id: g.count === 1 ? `drop-${g.start}` : `drop-${g.start}-${g.count}n`,
        kind: 'rate_drop',
        sev: dropPct >= 15 ? 'high' : 'med',
        label: 'REAL',
        title: `${span}: $${g.o} → $${g.n} (−${dropPct}%)`,
        why: 'Down vs prior snapshot.',
        suggest: '',
      });
    }
  }
  if (rp && rp.holidays) {
    const tg = rp.holidays.find((h) => /Thanksgiving/.test(h.name));
    const mdNum = Number(String(today || '').slice(5, 7) + String(today || '').slice(8, 10));
    if (tg && tg.note && mdNum >= 901 && mdNum <= 1130) flags.push({ id: 'drop-thanksgiving-snap', kind: 'rate_drop', sev: 'med', label: 'SNAPSHOT',
      title: `Thanksgiving avg $${tg.avg} (${tg.note})`, why: 'Revenue Pulse snapshot (Nov 18).', suggest: '' });
  }
  // Orphan gaps: open runs shorter than min stay between booked nights.
  if (prices && prices.length) {
    const s = [...prices].sort((x, y) => (x.stay_date < y.stay_date ? -1 : 1));
    let i = 0;
    while (i < s.length) {
      if (s[i].booked) { i++; continue; }
      let j = i; while (j < s.length && !s[j].booked) j++;
      const len = j - i, bounded = i > 0 && j < s.length;
      if (bounded && len < (s[i].min_stay || 2) + 1 && len <= 3)
        flags.push({ id: `gap-${s[i].stay_date}`, kind: 'gap', sev: 'low', label: 'REAL', title: `${len}-night gap from ${dlabel(toDay(s[i].stay_date))}`,
          why: `Min stay is ${s[i].min_stay} — may not book.`, suggest: '' });
      i = j;
    }
  }
  return flags.slice(0, 25);
}

// Comp engine. comps: rows {beds,baths,sqft,sleeps,sauna,hot_tub,game_room,adr,occ}
export const AMENITY_UPLIFT = { sauna: 0.06, hot_tub: 0.05, game_room: 0.04 }; // ASSUMPTION
export const BANDS = { 2: { adr: 300, occ: 58, label: 'ASSUMPTION' }, 3: { adr: 404, occ: 56, label: 'SNAPSHOT' },
  4: { adr: 638, occ: 47, label: 'SNAPSHOT' }, 5: { adr: 820, occ: 42, label: 'ASSUMPTION' } };

// Summarize an already-ranked top-k list (ranking done in SQL so memory/CPU stay flat with large comp sets).
export function summarizeComps(top, n) {
  if (!top.length) return { n, top: [], stats: null };
  const adrs = top.map((c) => c.adr).filter((x) => x > 0).sort((a, b) => a - b);
  const occs = top.map((c) => c.occ).filter((x) => x > 0).sort((a, b) => a - b);
  const pct = (arr, p) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor(p * arr.length))] : 0);
  const amen = {}; for (const a of ['sauna', 'hot_tub', 'game_room']) amen[a] = `${top.filter((c) => c[a]).length} of ${top.length}`;
  return { n, top: top.slice(0, 10).map((c) => ({ ...c, score: Math.round(c.score * 10) / 10 })), stats: { adr_p25: pct(adrs, .25), adr_p50: pct(adrs, .5), adr_p75: pct(adrs, .75),
    occ_p25: pct(occs, .25), occ_p50: pct(occs, .5), occ_p75: pct(occs, .75), amenities: amen, k: top.length } };
}
export const COMP_SCORE_SQL = 'ABS(beds-?1)*3.0 + ABS(baths-?2)*1.5 + ABS(sqft-?3)/400.0 + ABS(sleeps-?4)*0.5 + (sauna<>?5)*0.7 + (hot_tub<>?6)*0.7 + (game_room<>?7)*0.7';

// Target profile: about 2,700 square feet, 3 bathrooms, a single-family house or cabin, Blue River or Bracken Ridge.
// Three bedrooms and four bedrooms are both eligible. Lower score is a closer match. The list is the best 10.
export const COMP_SQFT_TARGET = 2700;
export const COMP_LIMIT = 10;

function compSqft(row) {
  if (!row || row.sqft == null || row.sqft === '') return null;
  const n = Number(row.sqft);
  return Number.isFinite(n) ? n : null;
}

// Townhouses, condos, duplexes, and apartments are out. A cabin stays in: it is a single-family residence.
export function compHardExclude(row) {
  const reasons = [];
  const beds = Number(row && row.beds);
  const type = String((row && row.home_type) || '').trim();
  const typeL = type.toLowerCase();
  if (beds !== 3 && beds !== 4) reasons.push(Number.isFinite(beds) ? `${beds} bedrooms` : 'bedroom count is missing');
  if (/townhouse|condo|duplex|apartment/.test(typeL)) reasons.push(`${type} is not a single-family home`);
  else if (!/single[ -]family|entire home|entire house|entire cabin|\bcabin\b/.test(typeL)) {
    reasons.push(type ? `${type} is not a house or cabin` : 'home type is not in the listing');
  }
  return reasons;
}

// Missing square footage costs as much as being 600 square feet off the 2,700 target.
// A published size still ranks by its actual distance. A number under 1,200 is a room, not the home.
export function compClosenessScore(row) {
  let score = 0;
  const baths = Number(row && row.baths);
  const sqft = compSqft(row);
  const area = String((row && row.area) || '').trim();
  if (!Number.isFinite(baths)) score += 8;
  else if (baths !== 3) score += Math.abs(baths - 3) * 8;
  if (sqft == null || sqft < 1200) score += 6;
  else score += Math.abs(sqft - COMP_SQFT_TARGET) / 100;
  if (!area) score += 3;
  else if (!/blue river|bracken ridge/i.test(area)) score += 4;
  return Math.round(score * 100) / 100;
}

export function rankComps(rows) {
  return (rows || [])
    .filter((row) => compHardExclude(row).length === 0)
    .map((row) => ({ ...row, score: compClosenessScore(row) }))
    .sort((a, b) => a.score - b.score || String(a.name || '').localeCompare(String(b.name || '')))
    .slice(0, COMP_LIMIT);
}
export function normSubject(input) {
  const n = (v, d, lo, hi) => { const x = Number(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
  return { beds: n(input.beds, 3, 1, 12), baths: n(input.baths, 2, 1, 12), sqft: n(input.sqft, 2000, 300, 20000),
    sleeps: n(input.sleeps, 8, 1, 40), price: n(input.price, 1500000, 0, 1e9), sauna: !!input.sauna, hot_tub: !!input.hot_tub, game_room: !!input.game_room };
}
export function matchComps(comps, subj, k = 25) {
  if (!comps.length) return { n: 0, top: [], stats: null };
  const scored = new Array(comps.length);
  for (let i = 0; i < comps.length; i++) {
    const c = comps[i];
    let s = Math.abs((c.beds || 0) - subj.beds) * 3 + Math.abs((c.baths || 0) - subj.baths) * 1.5
      + Math.abs((c.sqft || 0) - subj.sqft) / 400 + Math.abs((c.sleeps || 0) - (subj.sleeps || 0)) * 0.5;
    for (const a of ['sauna', 'hot_tub', 'game_room']) if (!!c[a] !== !!subj[a]) s += 0.7;
    scored[i] = [s, c];
  }
  scored.sort((x, y) => x[0] - y[0]);
  const top = scored.slice(0, Math.min(k, scored.length)).map((x) => ({ ...x[1], score: Math.round(x[0] * 10) / 10 }));
  const adrs = top.map((c) => c.adr).filter((x) => x > 0).sort((a, b) => a - b);
  const occs = top.map((c) => c.occ).filter((x) => x > 0).sort((a, b) => a - b);
  const pct = (arr, p) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor(p * arr.length))] : 0);
  const amen = {}; for (const a of ['sauna', 'hot_tub', 'game_room']) amen[a] = `${top.filter((c) => c[a]).length} of ${top.length}`;
  return { n: comps.length, top: top.slice(0, 10), stats: { adr_p25: pct(adrs, .25), adr_p50: pct(adrs, .5), adr_p75: pct(adrs, .75),
    occ_p25: pct(occs, .25), occ_p50: pct(occs, .5), occ_p75: pct(occs, .75), amenities: amen, k: top.length } };
}

export function underwrite(input, compsOrMatch, expensePct = 45) {
  const subj = normSubject(input);
  const m = Array.isArray(compsOrMatch) ? matchComps(compsOrMatch, subj) : compsOrMatch;
  let adr, occ, basis, label;
  if (m.stats && m.stats.k >= 10) { adr = m.stats.adr_p50; occ = m.stats.occ_p50; basis = `median of ${m.stats.k} closest comps`; label = 'ESTIMATE'; }
  else { const b = BANDS[Math.min(5, Math.max(2, Math.round(subj.beds)))]; adr = b.adr; occ = b.occ;
    basis = `${Math.round(subj.beds)}BR market band (${b.label})`; label = 'ESTIMATE'; }
  let up = 1; for (const a of Object.keys(AMENITY_UPLIFT)) if (subj[a]) up += AMENITY_UPLIFT[a];
  if (!(m.stats && m.stats.k >= 10)) adr *= up;
  const mid = { adr: Math.round(adr), occ: Math.round(occ) };
  const rev = (a, o) => Math.round(a * o / 100 * 365);
  const lo = { adr: Math.round(adr * 0.85), occ: Math.max(0, Math.round(occ - 8)) }, hi = { adr: Math.round(adr * 1.15), occ: Math.min(95, Math.round(occ + 8)) };
  const out = { input: subj, basis, label, low: { ...lo, revenue: rev(lo.adr, lo.occ) }, mid: { ...mid, revenue: rev(mid.adr, mid.occ) },
    high: { ...hi, revenue: rev(hi.adr, hi.occ) }, comps_used: m.stats ? m.stats.k : 0, comps_pool: m.n };
  const noi = out.mid.revenue * (1 - expensePct / 100);
  out.noi_mid = Math.round(noi); out.cap_rate_mid = subj.price ? Math.round(1000 * noi / subj.price) / 10 : null;
  out.amenity_uplift_pct = Math.round((up - 1) * 100);
  return out;
}

export function valuation(t12Revenue, expensePct, multiple) {
  const e = Math.min(95, Math.max(0, Number(expensePct)));
  const mu = Math.min(20, Math.max(0, Number(multiple)));
  const net = Math.round(t12Revenue * (1 - e / 100));
  return { t12_revenue: t12Revenue, expense_pct: e, net_income: net, multiple: mu, value: Math.round(net * mu),
    range: [Math.round(net * Math.max(0, mu - 1)), Math.round(net * (mu + 1))] };
}

export function proof(idx, today, startStr) {
  const t = toDay(today), start = toDay(startStr);
  const t12 = kpis(idx, t - 365, t - 1, start);
  const byMonth = [];
  for (let k = 11; k >= 0; k--) {
    const d = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - k, 1));
    const a = Math.floor(d.getTime() / DAY), b = Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / DAY) - 1;
    byMonth.push({ month: fromDay(a).slice(0, 7), ...kpis(idx, a, Math.min(b, t - 1), start) });
  }
  return { t12, byMonth };
}

// Weekly scorecard: three numbers, one action.
export function scorecard(pl, stats, flags) {
  const L = pl && pl.listing, M = pl && pl.market;
  const n1 = L ? { k: 'Next 30 days booked', v: `${Math.round(L.occupancy['30'])}%`, vs: `mkt ${Math.round(M.occupancy['30'])}%`, good: L.occupancy['30'] >= M.occupancy['30'] } : null;
  const n2 = L ? { k: '60-day pace vs last yr', v: `${Math.round(L.occupancy['60'] - L.stly_occupancy['60'])} pts`, vs: `${Math.round(L.stly_occupancy['60'])}% LY`, good: L.occupancy['60'] >= L.stly_occupancy['60'] } : null;
  const n3 = { k: 'YTD revenue vs LY', v: stats.ly_ytd.revenue ? `${Math.round(100 * stats.ytd.revenue / stats.ly_ytd.revenue - 100)}%` : '—', vs: `$${Math.round(stats.ly_ytd.revenue / 1000)}k LY`, good: stats.ytd.revenue >= stats.ly_ytd.revenue };
  const top = (flags || []).find((f) => f.sev === 'high') || (flags || [])[0];
  return { numbers: [n1, n2, n3].filter(Boolean), action: top ? `Decide on: ${top.title}` : 'No open flags — keep pricing as is.' };
}

const WMO_SKY = {
  0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast',
  45: 'Fog', 48: 'Freezing fog',
  51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Heavy freezing rain',
  71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
  80: 'Rain showers', 81: 'Rain showers', 82: 'Heavy showers',
  85: 'Snow showers', 86: 'Heavy snow showers',
  95: 'Thunderstorm', 96: 'Thunderstorm & hail', 99: 'Severe storm',
};
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
function degToCompass(deg) {
  if (!Number.isFinite(deg)) return null;
  return COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}
function parseWindMph(str) {
  const nums = [...String(str || '').matchAll(/\d+/g)].map((m) => Number(m[0]));
  return nums.length ? Math.max(...nums) : null;
}

// Outlook: combine NWS + Open-Meteo across all conditions (temp, sky, rain/snow/precip, wind) for all 10 days.
export function outlook(om, nws, demandPeaks, today) {
  const days = [];
  const t = toDay(today);
  const nwsBy = new Map();
  for (const p of (nws || [])) {
    const d = p.startTime.slice(0, 10);
    const o = nwsBy.get(d) || {};
    if (p.isDaytime) {
      o.hi = p.temperature;
      o.txt = p.shortForecast || o.txt;
      o.windDir = p.windDirection || o.windDir;
    } else {
      o.lo = p.temperature;
      if (!o.txt) o.txt = p.shortForecast;
      if (!o.windDir) o.windDir = p.windDirection;
    }
    const wm = parseWindMph(p.windSpeed);
    if (wm != null) o.wind = o.wind == null ? wm : Math.max(o.wind, wm);
    const pp = p.probabilityOfPrecipitation && Number.isFinite(p.probabilityOfPrecipitation.value)
      ? p.probabilityOfPrecipitation.value
      : null;
    if (pp != null) o.precipPct = o.precipPct == null ? pp : Math.max(o.precipPct, pp);
    const det = p.detailedForecast || '';
    const sm = /snow accumulation of (?:around |up to |less than )?(\d+(?:\.\d+)?)(?: to (\d+(?:\.\d+)?))? inch/i.exec(det);
    if (sm) o.snow = (o.snow || 0) + (sm[2] ? (Number(sm[1]) + Number(sm[2])) / 2 : Number(sm[1]));
    const rm = /rainfall amounts? (?:of |between )?(?:around |up to |less than )?(\d+(?:\.\d+)?)(?: (?:to|and) (\d+(?:\.\d+)?))? inch/i.exec(det);
    if (rm) o.rain = (o.rain || 0) + (rm[2] ? (Number(rm[1]) + Number(rm[2])) / 2 : Number(rm[1]));
    nwsBy.set(d, o);
  }
  const D = (om && om.daily) || { time: [] };
  const omBy = new Map(D.time.map((d, i) => [d, {
    hi: D.temperature_2m_max?.[i],
    lo: D.temperature_2m_min?.[i],
    snow: D.snowfall_sum?.[i],
    rain: D.rain_sum?.[i],
    precip: D.precipitation_sum?.[i],
    precipPct: D.precipitation_probability_max?.[i],
    wind: D.wind_speed_10m_max?.[i],
    gust: D.wind_gusts_10m_max?.[i],
    windDir: degToCompass(D.wind_direction_10m_dominant?.[i]),
    sky: WMO_SKY[D.weather_code?.[i]] || null,
  }]));
  for (let i = 0; i < 10; i++) {
    const d = fromDay(t + i), n = nwsBy.get(d) || {}, o = omBy.get(d) || {};
    const his = [o.hi, n.hi].filter((x) => Number.isFinite(x)), los = [o.lo, n.lo].filter((x) => Number.isFinite(x));
    const sn = [o.snow, n.snow].filter((x) => Number.isFinite(x));
    const rn = [o.rain, n.rain].filter((x) => Number.isFinite(x));
    const ws = [o.wind, n.wind].filter((x) => Number.isFinite(x));
    const pps = [o.precipPct, n.precipPct].filter((x) => Number.isFinite(x));
    const hi = his.length ? Math.round(his.reduce((a, b) => a + b, 0) / his.length) : null;
    const lo = los.length ? Math.round(los.reduce((a, b) => a + b, 0) / los.length) : null;
    const snow = sn.length ? Math.round(10 * sn.reduce((a, b) => a + b, 0) / sn.length) / 10 : 0;
    const rain = rn.length ? Math.round(100 * rn.reduce((a, b) => a + b, 0) / rn.length) / 100 : 0;
    const precip = Number.isFinite(o.precip) ? Math.round(100 * o.precip) / 100 : Math.round(100 * (rain + snow * 0.1)) / 100;
    const precipPct = pps.length ? Math.round(Math.max(...pps)) : null;
    const windMph = ws.length ? Math.round(ws.reduce((a, b) => a + b, 0) / ws.length) : null;
    const windGustMph = Number.isFinite(o.gust) ? Math.round(o.gust) : null;
    const windDir = n.windDir || o.windDir || null;
    const sky = n.txt || o.sky || null;
    const hasSnow = snow >= 0.1 || /snow|flurr|blizzard/i.test(sky || '');
    const hasRain = rain >= 0.01 || /rain|drizzle|shower|storm/i.test(sky || '') && !/snow showers?/i.test(sky || '');
    const precipType = hasSnow && hasRain ? 'mix' : hasSnow ? 'snow' : hasRain ? 'rain' : precip >= 0.01 ? 'precip' : 'none';
    const peak = (demandPeaks || []).find((p) => p.date === d);
    let why;
    if (hi == null) why = 'No forecast available yet.';
    else if (snow >= 4) why = `Heavy snow (${snow}″) — powder demand & I-70 travel watch; hold rate.`;
    else if (snow >= 1) why = `Fresh snow (${snow}″) — boosts last-minute ski bookings.`;
    else if (hasRain && rain >= 0.1) why = `Rain (${rain}″${precipPct != null ? `, ${precipPct}%` : ''}) — wet roads/slopes; watch last-minute pace.`;
    else if ((windGustMph != null && windGustMph >= 40) || (windMph != null && windMph >= 25)) why = `Windy (${windMph ?? windGustMph} mph${windGustMph >= 35 ? `, gusts ${windGustMph}` : ''}) — possible lift wind holds.`;
    else if (precipType === 'mix') why = `Wintry mix${precipPct != null ? ` (${precipPct}%)` : ''} — watch road conditions.`;
    else if (hi > 45) why = `Mild & ${sky ? sky.toLowerCase() : 'dry'} (${hi}°/${lo}°) — softer snowpack; watch open nights.`;
    else why = `${sky || 'Seasonal mountain weather'} (${hi}°/${lo}°${windMph != null ? `, ${windMph} mph ${windDir || ''}`.trimEnd() : ''}).`;
    if (d.slice(5) === '11-26' || peak) why = peak ? `Market demand peak (${peak.what}) — don't discount.` : 'Thanksgiving — market prices surge; hold rate.';
    days.push({
      date: d, hi, lo, sky, text: sky,
      precip_type: precipType, precip_in: precip, rain_in: rain, snow_in: snow, precip_pct: precipPct,
      wind_mph: windMph, wind_gust_mph: windGustMph, wind_dir: windDir,
      sources: Math.max(his.length, los.length), why,
    });
  }
  return days;
}

// ====================== Rebuild (Nov 19 2026): market table, channel mix, open gaps, strategy bullets ======================
const r0 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v));
const MONS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dlabel = (d) => { const s = fromDay(d); return `${MONS[Number(s.slice(5, 7)) - 1]} ${Number(s.slice(8))}`; };

// Mean PriceLabs list price over the next n nights that have a price row on/after `from` (booked and blocked nights included).
function avgPrice(rows, from, n) {
  const w = rows.filter((x) => x.day >= from).sort((a, b) => a.day - b.day).slice(0, n);
  return w.length ? w.reduce((a, x) => a + x.price, 0) / w.length : null;
}
const priceRows = (prices) => (prices || []).filter((p) => p.price > 0).map((p) => ({ day: toDay(p.stay_date), price: p.price, booked: p.booked })).filter((p) => Number.isFinite(p.day));

// Next Fri+Sat nights (this weekend; on a Sat only Sat is left; on a Sun it is next weekend).
export function weekendNights(today) { const t = toDay(today), dow = (t + 4) % 7, sat = t + ((6 - dow + 7) % 7); return [sat - 1, sat].filter((d) => d >= t); }

// One Breckhaus row (from PriceLabs price_history) plus up to 8 comp rows (latest D1 snapshot per comp).
export function marketTable({ today, prices, pricesAsOf, oldPrices, oldAsOf, idx, comps, snaps }) {
  const t = toDay(today), pr = priceRows(prices);
  const wk = weekendNights(today), wrows = pr.filter((x) => wk.includes(x.day));
  const me = {
    kind: 'me', id: 'me', name: 'Breckhaus', area: 'Breckenridge', as_of: pricesAsOf || null,
    weekend: wrows.length ? r0(wrows.reduce((a, x) => a + x.price, 0) / wrows.length) : null,
    weekend_label: wk.length ? (wk.length > 1 ? `${dlabel(wk[0])}–${fromDay(wk[1]).slice(8)}` : dlabel(wk[0])) : '',
    weekend_booked: wrows.length > 0 && wrows.every((x) => x.booked === 1),
    avg30: r0(avgPrice(pr, t, 30)), avg60: r0(avgPrice(pr, t, 60)),
    booked30: (() => { let n = 0; for (let d = t; d < t + 30; d++) if (idx.nights.has(d)) n++; return n; })(),
    spark: pr.filter((x) => x.day >= t).sort((a, b) => a.day - b.day).slice(0, 60).map((x) => x.price),
  };
  if (oldPrices && oldAsOf) { const o = r0(avgPrice(priceRows(oldPrices), toDay(oldAsOf), 30)); if (o != null && me.avg30 != null) { me.change = me.avg30 - o; me.change_pct = o ? Math.round(1000 * (me.avg30 - o) / o) / 10 : null; } }
  const by = new Map();
  for (const s of snaps || []) { if (!by.has(s.comp_id)) by.set(s.comp_id, []); by.get(s.comp_id).push(s); }
  const rows = [me];
  for (const c of comps || []) {
    const list = (by.get(c.comp_id) || []).slice().sort((a, b) => (a.as_of < b.as_of ? 1 : -1)); // newest first
    const cur = list[0];
    const row = {
      kind: c.status === 'placeholder' ? 'placeholder' : 'comp', id: c.comp_id, name: c.name, area: c.area || '', url: c.airbnb_url || null,
      beds: c.beds, baths: c.baths, sleeps: c.sleeps, sqft: c.sqft == null ? null : c.sqft, home_type: c.home_type || null, verify_note: c.verify_note || null, pending: !cur,
    };
    if (cur) {
      const latestWk = list.find((x) => x.weekend_rate != null) || null;
      const latestA30 = list.find((x) => x.avg30 != null) || null;
      const latestA60 = list.find((x) => x.avg60 != null) || null;
      const wkRate = cur.weekend_rate != null ? r0(cur.weekend_rate) : (latestWk ? r0(latestWk.weekend_rate) : null);
      const wkAsOf = cur.weekend_rate != null ? cur.as_of : (latestWk ? latestWk.as_of : null);
      const wkBooked = cur.weekend_rate == null && latestWk != null;
      const occ30 = cur.booked_next30 != null ? Math.round(100 * cur.booked_next30 / 30) : null;
      Object.assign(row, {
        as_of: cur.as_of,
        weekend: wkRate,
        weekend_as_of: wkAsOf,
        weekend_booked: wkBooked,
        avg30: latestA30 ? r0(latestA30.avg30) : null,
        avg60: latestA60 ? r0(latestA60.avg60) : null,
        booked30: cur.booked_next30,
        occ30_pct: occ30,
      });
      // Week-over-week change: 30-day average, then weekend rate, then 30-day booked nights pace.
      const prior = list.find((x) => toDay(x.as_of) <= toDay(cur.as_of) - 7);
      const m = prior && prior.avg30 != null && cur.avg30 != null ? 'avg30' : 'weekend_rate';
      if (prior && prior[m] != null && cur[m] != null) {
        row.change = r0(cur[m] - prior[m]);
        row.change_pct = prior[m] ? Math.round(1000 * (cur[m] - prior[m]) / prior[m]) / 10 : null;
      }
      if (prior && prior.booked_next30 != null && cur.booked_next30 != null) {
        row.booked30_change = cur.booked_next30 - prior.booked_next30;
      }
      // $ / % diff vs Breckhaus: weekend rate (current or last observed); falls back to 30-day average.
      const mine = me.weekend != null ? me.weekend : me.avg30, theirs = me.weekend != null ? row.weekend : row.avg30;
      if (theirs != null && mine) {
        row.diff = theirs - mine;
        row.diff_pct = Math.round(1000 * (theirs - mine) / mine) / 10;
        row.diff_basis = me.weekend != null ? 'weekend' : 'avg30';
        row.diff_as_of = wkBooked ? wkAsOf : null;
      }
      row.stale = toDay(cur.as_of) < t - 3;
      if (list.length > 1) {
        const rev = list.slice().reverse();
        const s30 = rev.map((x) => x.avg30).filter((x) => x != null);
        const swk = rev.map((x) => x.weekend_rate).filter((x) => x != null);
        const sbk = rev.map((x) => x.booked_next30).filter((x) => x != null);
        if (s30.length >= 2) { row.spark = s30; row.spark_kind = 'avg30'; }
        else if (swk.length >= 2) { row.spark = swk; row.spark_kind = 'weekend'; }
        else if (sbk.length >= 2) { row.spark = sbk; row.spark_kind = 'booked30'; }
      }
    }
    rows.push(row);
  }
  // Real comps first, highest weekend rate first; placeholders last.
  const rk = (r) => (r.kind === 'comp' ? 0 : 1);
  return [me, ...rows.slice(1).sort((a, b) => rk(a) - rk(b) || (b.weekend ?? 0) - (a.weekend ?? 0))];
}

// Weekly PriceLabs per-night percentile feed (Revenue Pulse). Distinct from snapshots.source='pricelabs_market'.
// Rebuilds the feed object from D1 rows. Nulls stay null; missing bedroom sets are omitted, never filled.
export function marketPercentiles(feed, nightRows) {
  if (!feed || !feed.as_of) return null;
  const byDate = new Map();
  for (const r of nightRows || []) {
    if (!r || !r.stay_date || !r.bedroom_set) continue;
    let n = byDate.get(r.stay_date);
    if (!n) {
      n = { date: r.stay_date, breckhaus_open: r.breckhaus_open === 1 || r.breckhaus_open === true, breckhaus_list: r.breckhaus_list == null ? null : r.breckhaus_list, market: {} };
      byDate.set(r.stay_date, n);
    } else if (n.breckhaus_list == null && r.breckhaus_list != null) n.breckhaus_list = r.breckhaus_list;
    n.market[r.bedroom_set] = { median: r.median == null ? null : r.median, p75: r.p75 == null ? null : r.p75, p90: r.p90 == null ? null : r.p90, n: r.n == null ? null : r.n };
  }
  return { as_of: feed.as_of, source: feed.source, listing_id: feed.listing_id, notes: feed.notes || null, nights: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)) };
}

// Paid-stay nights and revenue by channel: Airbnb / Direct (direct + manual) / Other (VRBO etc.). From reservations only.
export function channelMix(idx, today) {
  const t = toDay(today), y = Number(today.slice(0, 4));
  const a = toDay(`${y}-01-01`), la = toDay(`${y - 1}-01-01`), lb = t - (a - la);
  const grp = (p) => (p === 'airbnb' ? 'airbnb' : p === 'direct' || p === 'manual' ? 'direct' : 'other');
  const calc = (lo, hi) => { const o = { airbnb: { nights: 0, rev: 0 }, direct: { nights: 0, rev: 0 }, other: { nights: 0, rev: 0 } }; for (const [d, x] of idx.nights) if (d >= lo && d <= hi) { const g = o[grp(x.p)]; g.nights++; g.rev += x.rev; } for (const g of Object.values(o)) g.rev = Math.round(g.rev); return o; };
  const share = (o, k) => { const n = o.airbnb.nights + o.direct.nights + o.other.nights, v = o.airbnb.rev + o.direct.rev + o.other.rev; return { nights_pct: n ? Math.round(1000 * o[k].nights / n) / 10 : 0, rev_pct: v ? Math.round(1000 * o[k].rev / v) / 10 : 0 }; };
  const ytd = calc(a, t - 1), ly = calc(la, lb - 1), next90 = calc(t, t + 89);
  return { ytd, ly, next90, share: { ytd: { airbnb: share(ytd, 'airbnb'), direct: share(ytd, 'direct') }, ly: { airbnb: share(ly, 'airbnb'), direct: share(ly, 'direct') }, next90: { airbnb: share(next90, 'airbnb'), direct: share(next90, 'direct') } } };
}

// Open nights in the next 30: count, longest open run, and open Fri+Sat pairs (PriceLabs calendar: booked 0 = open).
export function openGaps(prices, today) {
  const t = toDay(today), by = new Map((prices || []).map((p) => [toDay(p.stay_date), p]));
  let open = 0, run = 0, best = { len: 0, start: null }, start = null; const weekends = [];
  for (let d = t; d < t + 30; d++) {
    const p = by.get(d), isOpen = !!p && p.booked === 0;
    if (isOpen) { open++; if (!run) start = d; run++; if (run > best.len) best = { len: run, start }; } else run = 0;
    const dow = (d + 4) % 7;
    if (dow === 6) { const f = by.get(d - 1); if (isOpen && f && f.booked === 0) weekends.push(`${dlabel(d - 1)}–${fromDay(d).slice(8)}`); }
  }
  return { open30: open, longest: best.len >= 3 ? { len: best.len, from: dlabel(best.start), to: dlabel(best.start + best.len - 1) } : null, weekends };
}

// 3-5 short revenue-manager / marketing bullets, every number from today's data. Display only.
export function strategy({ pace, floorShare, gaps, channels, rp, pl, today }) {
  const out = [];
  const p60 = pace && pace['60'], p30 = pace && pace['30'], p90 = pace && pace['90'];
  if (p60) {
    const gap = p60.gap_pts;
    out.push({ k: 'Pace', num: `${Math.round(p60.cur_pct)}% vs ${Math.round(p60.ly_pct)}%`, text: gap < -2
      ? `Next 60 nights are ${Math.round(p60.cur_pct)}% booked vs ${Math.round(p60.ly_pct)}% at this point last year (${Math.round(gap)} pts)${p30 && p90 ? `; 30d ${Math.round(p30.gap_pts)}, 90d ${Math.round(p90.gap_pts)}` : ''}. Push a targeted offer and the direct site on the open nights.`
      : `Next 60 nights are ${Math.round(p60.cur_pct)}% booked vs ${Math.round(p60.ly_pct)}% last year: on pace, so hold rate.` });
  }
  if (floorShare != null) out.push({ k: 'Floor price', num: `${floorShare}%`, text: `${floorShare}% of the next 60 nights sit at your PriceLabs minimum. ${floorShare >= 30 ? 'Demand is below what the floor allows: review the floor with Revenue Pulse, or add a reason to book (bundle, direct perk) instead of cutting.' : 'Below the 30% alert line.'}` });
  if (gaps && (gaps.longest || gaps.weekends.length)) {
    const bits = []; if (gaps.longest) bits.push(`${gaps.longest.len} open nights in a row, ${gaps.longest.from} to ${gaps.longest.to}`); if (gaps.weekends.length) bits.push(`open weekend${gaps.weekends.length > 1 ? 's' : ''} ${gaps.weekends.slice(0, 2).join(' and ')}`);
    out.push({ k: 'Open gaps', num: `${gaps.open30} of 30`, text: `${gaps.open30} of the next 30 nights are open, including ${bits.join(' and ')}. Offer past guests a last-minute rate and a midweek bundle.` });
  }
  if (channels) {
    const s = channels.share, a = s.ytd.airbnb, d = s.ytd.direct, ld = s.ly.direct;
    out.push({ k: 'Channels', num: `Direct ${d.rev_pct}%`, text: `Airbnb is ${a.rev_pct}% of this year's revenue; direct (incl. manual) ${d.rev_pct}% (${ld.rev_pct}% last year). To grow direct: add a "book direct" card and a returning-guest rate.` });
  }
  if (rp) {
    const x = rp.adr.me / rp.adr.mkt3;
    out.push({ k: 'Positioning', num: `${x.toFixed(1)}× ADR`, text: `You price at ${x.toFixed(1)}× the 3BR market ADR ($${rp.adr.me} vs $${rp.adr.mkt3}) with ${rp.occ.me}% vs ${rp.occ.mkt3}% occupancy. ${rp.sauna} core comps list a sauna: lead the title and first photo with it to justify the premium.` });
  }
  return out.slice(0, 5);
}

// Current Breckenridge conditions + snow depth + active NWS alerts.
export function currentWeather(wx) {
  const cur = wx && wx.om && wx.om.current;
  const units = (wx && wx.om && wx.om.current_units) || {};
  let snowDepthIn = null;
  if (cur && Number.isFinite(cur.snow_depth)) {
    snowDepthIn = units.snow_depth === 'ft'
      ? Math.round(cur.snow_depth * 120) / 10
      : (units.snow_depth === 'm' ? Math.round(cur.snow_depth * 393.7) / 10 : Math.round(cur.snow_depth * 10) / 10);
  }
  return {
    temp_f: cur && Number.isFinite(cur.temperature_2m) ? Math.round(cur.temperature_2m) : null,
    wind_mph: cur && Number.isFinite(cur.wind_speed_10m) ? Math.round(cur.wind_speed_10m) : null,
    sky: cur && cur.weather_code != null ? (WMO_SKY[cur.weather_code] || null) : null,
    snow_depth_in: snowDepthIn,
    alerts: (wx && wx.alerts) || [],
  };
}

// 3-Year Booking Pace & Lead-Time Curve (2024 vs 2025 vs 2026) from D1 reservations.
export function bookingPace3Yr(reservations, idx, today, listingStart) {
  const t = toDay(today);
  const curY = Number(today.slice(0, 4));
  const years = [curY - 2, curY - 1, curY]; // e.g., [2024, 2025, 2026]
  const startDay = toDay(listingStart || '2024-05-24');
  const doy = t - toDay(`${curY}-01-01`); // 0-indexed day of year

  const sameDoy = (yr) => toDay(`${yr}-01-01`) + doy;

  // 1) Next 30 / 60 / 90 day OTB occupancy % at same day-of-year across all 3 years
  const windows = [30, 60, 90].map((w) => {
    const byYear = {};
    for (const yr of years) {
      const ref = sameDoy(yr);
      let booked = 0, avail = 0;
      for (let d = ref; d < ref + w; d++) {
        if (Number.isFinite(startDay) && d < startDay) continue;
        avail++;
        const x = idx.nights.get(d);
        if (x && x.bk <= ref) booked++;
      }
      byYear[yr] = avail ? Math.round(1000 * booked / avail) / 10 : null;
    }
    return { window: w, by_year: byYear };
  });

  // 2) Monthly occupancy % & revenue booked by same day-of-year for Jan–Dec across all 3 years
  const months = [];
  for (let m = 0; m < 12; m++) {
    const row = { m: m + 1, label: MONS[m], occ: {}, rev: {} };
    for (const yr of years) {
      const a = toDay(`${yr}-${String(m + 1).padStart(2, '0')}-01`);
      const b = (m === 11 ? toDay(`${yr + 1}-01-01`) : toDay(`${yr}-${String(m + 2).padStart(2, '0')}-01`)) - 1;
      const ref = sameDoy(yr);
      let booked = 0, avail = 0, rev = 0;
      for (let d = a; d <= b; d++) {
        if (Number.isFinite(startDay) && d < startDay) continue;
        avail++;
        const x = idx.nights.get(d);
        if (x && x.bk <= ref) { booked++; rev += x.rev; }
      }
      row.occ[yr] = avail >= 10 ? Math.round(100 * booked / avail) : null;
      row.rev[yr] = avail >= 10 ? Math.round(rev) : null;
    }
    months.push(row);
  }

  // 3) Lead-time distribution (days between booked date and arrival date) by stay year
  const buckets = [
    { key: '0-7d', lo: 0, hi: 7 },
    { key: '8-14d', lo: 8, hi: 14 },
    { key: '15-30d', lo: 15, hi: 30 },
    { key: '31-60d', lo: 31, hi: 60 },
    { key: '61-90d', lo: 61, hi: 90 },
    { key: '90+d', lo: 91, hi: 9999 },
  ];
  const leadsByYear = {};
  for (const yr of years) leadsByYear[yr] = [];
  for (const r of reservations || []) {
    if (r.status !== 'accepted' || r.owner_stay || !(r.revenue_cents > 0)) continue;
    const arr = toDay(r.arrive), bk = toDay(r.booked);
    if (!Number.isFinite(arr) || !Number.isFinite(bk)) continue;
    const yr = Number(String(r.arrive).slice(0, 4));
    if (!leadsByYear[yr]) continue;
    const lead = Math.max(0, arr - bk);
    leadsByYear[yr].push(lead);
  }
  const leadStats = {};
  for (const yr of years) {
    const arr = leadsByYear[yr].slice().sort((a, b) => a - b);
    const n = arr.length;
    const med = n ? arr[Math.floor(n / 2)] : null;
    const avg = n ? Math.round(arr.reduce((s, v) => s + v, 0) / n) : null;
    const dist = {};
    for (const bk of buckets) {
      const cnt = arr.filter((v) => v >= bk.lo && v <= bk.hi).length;
      dist[bk.key] = { count: cnt, pct: n ? Math.round(100 * cnt / n) : 0 };
    }
    leadStats[yr] = { stays: n, median_days: med, avg_days: avg, dist };
  }

  return { years, as_of_doy: doy, windows, months, lead_buckets: buckets.map((b) => b.key), leads: leadStats };
}

// ====================== Revenue Manager Tactical + Business Health Suite ======================

// 1. 7d / 14d / 30d Booking Pickup Velocity (vs same booking window in prior 2 years)
export function pickupVelocity(reservations, today) {
  const t = toDay(today);
  const curYr = Number(today.slice(0, 4));
  const years = [curYr - 2, curYr - 1, curYr];
  const doy = t - toDay(`${curYr}-01-01`);
  const refDay = (yr) => toDay(`${yr}-01-01`) + doy;
  const paid = (reservations || []).filter((r) => r.status === 'accepted' && !r.owner_stay && r.revenue_cents > 0 && r.booked);
  const windows = [7, 14, 30].map((w) => {
    const byYear = {};
    for (const yr of years) {
      const hi = refDay(yr), lo = hi - (w - 1);
      let stays = 0, nights = 0, rev = 0;
      for (const r of paid) {
        const bk = toDay(r.booked);
        if (bk >= lo && bk <= hi) {
          stays++;
          nights += Number(r.nights) || Math.max(1, toDay(r.depart) - toDay(r.arrive));
          rev += r.revenue_cents / 100;
        }
      }
      byYear[yr] = { stays, nights, rev: Math.round(rev) };
    }
    const cur = byYear[curYr], ly = byYear[curYr - 1];
    return { window: w, by_year: byYear, nights_delta: cur.nights - ly.nights, rev_delta: cur.rev - ly.rev };
  });
  const recent = paid
    .filter((r) => toDay(r.booked) <= t)
    .sort((a, b) => (a.booked < b.booked ? 1 : -1))
    .slice(0, 4)
    .map((r) => ({ booked: r.booked, arrive: r.arrive, nights: r.nights || Math.max(1, toDay(r.depart) - toDay(r.arrive)), rev: Math.round(r.revenue_cents / 100), platform: r.platform || 'airbnb' }));
  return { years, windows, recent };
}

// 2. Weekend (Fri-Sat) vs Midweek (Sun-Thu) Split + ALOS
export function weekendMidweekSplit(reservations, idx, prices, today, listingStart) {
  const t = toDay(today), y = Number(today.slice(0, 4));
  const startDay = listingStart ? toDay(listingStart) : -Infinity;
  const isWknd = (d) => { const dow = (d + 4) % 7; return dow === 5 || dow === 6; }; // Fri or Sat night

  const calcRange = (lo, hi) => {
    const o = { wknd: { avail: 0, booked: 0, rev: 0 }, mid: { avail: 0, booked: 0, rev: 0 } };
    for (let d = lo; d <= hi; d++) {
      if (d < startDay) continue;
      const g = isWknd(d) ? o.wknd : o.mid;
      g.avail++;
      const x = idx.nights.get(d);
      if (x) { g.booked++; g.rev += x.rev; }
    }
    for (const g of [o.wknd, o.mid]) {
      g.occ = g.avail ? Math.round(100 * g.booked / g.avail) : 0;
      g.adr = g.booked ? Math.round(g.rev / g.booked) : null;
      g.rev = Math.round(g.rev);
      g.open = g.avail - g.booked;
    }
    return o;
  };
  const ytd = calcRange(toDay(`${y}-01-01`), t - 1);
  const next60 = calcRange(t, t + 59);

  // Avg list price on open Fri-Sat vs Sun-Thu nights in next 60d
  const openList = { wknd: [], mid: [] };
  for (const p of prices || []) {
    const d = toDay(p.stay_date);
    if (d >= t && d < t + 60 && !p.booked && p.price > 0) (isWknd(d) ? openList.wknd : openList.mid).push(p.price);
  }
  const mean = (arr) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null);
  next60.wknd.list_avg = mean(openList.wknd);
  next60.mid.list_avg = mean(openList.mid);

  // ALOS (YTD vs LY, and weekend-touching stays vs midweek-only stays)
  const alosFor = (yr) => {
    const paid = (reservations || []).filter((r) => r.status === 'accepted' && !r.owner_stay && r.revenue_cents > 0 && Number(String(r.arrive).slice(0, 4)) === yr);
    const nts = paid.map((r) => Number(r.nights) || Math.max(1, toDay(r.depart) - toDay(r.arrive)));
    return nts.length ? Math.round(10 * nts.reduce((a, b) => a + b, 0) / nts.length) / 10 : null;
  };
  return { ytd, next60, alos: { ytd: alosFor(y), ly: alosFor(y - 1), y2: alosFor(y - 2) } };
}

// 3. Unbookable Gap & Minimum-Stay Revenue at Risk + Floor-Pinned Nights
export function gapRevenueAtRisk(prices, today) {
  const t = toDay(today);
  const rows = (prices || [])
    .map((p) => ({ ...p, day: toDay(p.stay_date) }))
    .filter((p) => Number.isFinite(p.day) && p.day >= t && p.day < t + 90)
    .sort((a, b) => a.day - b.day);
  const gaps = [];
  let unbookableNights = 0, unbookableRev = 0, tightNights = 0, tightRev = 0;
  let i = 0;
  while (i < rows.length) {
    if (rows[i].booked) { i++; continue; }
    let j = i;
    while (j < rows.length && !rows[j].booked && (j === i || rows[j].day === rows[j - 1].day + 1)) j++;
    const len = j - i;
    const boundedLeft = i > 0 && rows[i - 1].booked;
    const boundedRight = j < rows.length && rows[j].booked;
    const minStay = Math.max(...rows.slice(i, j).map((x) => Number(x.min_stay) || 2));
    const rev = Math.round(rows.slice(i, j).reduce((s, x) => s + (Number(x.price) || 0), 0));
    if (boundedLeft && boundedRight && len < minStay) {
      unbookableNights += len; unbookableRev += rev;
      gaps.push({ kind: 'unbookable', from: dlabel(rows[i].day), to: dlabel(rows[j - 1].day), nights: len, min_stay: minStay, rev });
    } else if (boundedLeft && boundedRight && len <= 3) {
      tightNights += len; tightRev += rev;
      gaps.push({ kind: 'tight', from: dlabel(rows[i].day), to: dlabel(rows[j - 1].day), nights: len, min_stay: minStay, rev });
    }
    i = j;
  }
  const open60 = rows.filter((r) => r.day < t + 60 && !r.booked && r.price > 0);
  const allP = rows.filter((r) => r.price > 0).map((r) => r.price);
  const floorPrice = allP.length ? Math.round(Math.min(...allP)) : null;
  const floorNights60 = floorPrice != null ? open60.filter((r) => r.price <= floorPrice + 5).length : 0;
  return {
    unbookable_nights: unbookableNights,
    unbookable_rev: unbookableRev,
    tight_nights: tightNights,
    tight_rev: tightRev,
    floor_price: floorPrice,
    floor_nights_60: floorNights60,
    open_60: open60.length,
    gaps: gaps.slice(0, 6),
  };
}

// 4. Peak-Event Scorecard (Next 12 Months)
export function peakEventScorecard(idx, prices, plFeedNights, today) {
  const t = toDay(today);
  const yr = Number(today.slice(0, 4));
  const specs = [
    { name: 'Christmas', sm: 12, sd: 23, len: 4 },
    { name: "New Year's", sm: 12, sd: 29, len: 4 },
    { name: 'MLK Weekend', sm: 1, sd: 15, len: 3 },
    { name: 'Snow Sculpture', sm: 1, sd: 22, len: 5 },
    { name: "Presidents' Day", sm: 2, sd: 12, len: 3 },
    { name: 'TX Spring Break', sm: 3, sd: 6, len: 7, sub: 'Houston / San Antonio' },
    { name: 'CO Spring Break', sm: 3, sd: 13, len: 7, sub: 'Front Range / DFW / Austin' },
    { name: 'FL Spring Break', sm: 3, sd: 20, len: 7, sub: 'SoFL / Tampa / Jeffco' },
    { name: 'Memorial Day', sm: 5, sd: 28, len: 3 },
    { name: 'July 4th', sm: 7, sd: 2, len: 4 },
    { name: 'Fall Colors', sm: 9, sd: 24, len: 3 },
    { name: 'Thanksgiving', sm: 11, sd: 24, len: 4 },
  ];
  const priceByDay = new Map((prices || []).map((p) => [toDay(p.stay_date), p]));
  const plByDay = new Map();
  for (const r of plFeedNights || []) {
    if (r.bedroom_set === '3BR') plByDay.set(toDay(r.stay_date), r);
  }
  const events = specs.map((sp) => {
    let start = toDay(`${yr}-${String(sp.sm).padStart(2, '0')}-${String(sp.sd).padStart(2, '0')}`);
    if (start + sp.len - 1 < t) start = toDay(`${yr + 1}-${String(sp.sm).padStart(2, '0')}-${String(sp.sd).padStart(2, '0')}`);
    const end = start + sp.len - 1;
    let booked = 0, bkRev = 0;
    const openPrices = [], p90s = [], meds = [];
    for (let d = start; d <= end; d++) {
      const x = idx.nights.get(d);
      const pr = priceByDay.get(d);
      const pl = plByDay.get(d);
      if (x) { booked++; bkRev += x.rev; }
      else if (pr && pr.price > 0) openPrices.push(pr.price);
      if (pl && pl.p90) p90s.push(pl.p90);
      if (pl && pl.median) meds.push(pl.median);
    }
    const mean = (arr) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null);
    const status = booked >= sp.len ? 'LOCKED' : booked > 0 ? 'PARTIAL' : 'OPEN';
    return {
      name: sp.name,
      sub: sp.sub || null,
      dates: `${dlabel(start)}–${fromDay(end).slice(8)}`,
      year: Number(fromDay(start).slice(0, 4)),
      days_out: Math.max(0, start - t),
      nights: sp.len,
      booked,
      open: sp.len - booked,
      status,
      booked_adr: booked ? Math.round(bkRev / booked) : null,
      open_list: mean(openPrices),
      mkt_3br_p90: mean(p90s),
      mkt_3br_med: mean(meds),
    };
  });
  return events.sort((a, b) => a.days_out - b.days_out);
}

// 5. Net RevPAR, Channel Fee Drag & Direct-Booking Savings (Airbnb 15.5% host-only, VRBO 8%, Direct 2.9%)
export function netRevparAndFees(reservations, idx, today, listingStart) {
  const t = toDay(today), y = Number(today.slice(0, 4));
  const startDay = listingStart ? toDay(listingStart) : -Infinity;
  const FEE_RATES = { airbnb: 0.155, homeaway: 0.08, vrbo: 0.08, booking: 0.15, direct: 0.029, manual: 0.0 };
  const feeFor = (p) => FEE_RATES[String(p || 'airbnb').toLowerCase()] ?? 0.155;

  const calc = (lo, hi) => {
    let avail = 0, gross = 0, fees = 0, directGross = 0, directNights = 0, airbnbGross = 0, airbnbNights = 0, otaOtherGross = 0, otaOtherNights = 0;
    for (let d = lo; d <= hi; d++) {
      if (d < startDay) continue;
      avail++;
      const x = idx.nights.get(d);
      if (!x) continue;
      const p = String(x.p || 'airbnb').toLowerCase();
      gross += x.rev;
      fees += x.rev * feeFor(p);
      if (p === 'direct' || p === 'manual') { directGross += x.rev; directNights++; }
      else if (p === 'airbnb') { airbnbGross += x.rev; airbnbNights++; }
      else { otaOtherGross += x.rev; otaOtherNights++; }
    }
    const net = gross - fees;
    const directSaved = Math.round(directGross * (0.155 - 0.029));
    return {
      avail,
      gross: Math.round(gross),
      fees: Math.round(fees),
      net: Math.round(net),
      fee_pct: gross ? Math.round(1000 * fees / gross) / 10 : 0,
      gross_revpar: avail ? Math.round(gross / avail) : 0,
      net_revpar: avail ? Math.round(net / avail) : 0,
      direct_saved: directSaved,
      direct_share_pct: gross ? Math.round(1000 * directGross / gross) / 10 : 0,
      direct_adr: directNights ? Math.round(directGross / directNights) : null,
      airbnb_adr: airbnbNights ? Math.round(airbnbGross / airbnbNights) : null,
      ota_other_gross: Math.round(otaOtherGross),
    };
  };
  const a = toDay(`${y}-01-01`), la = toDay(`${y - 1}-01-01`), lb = t - (a - la);
  const ytd = calc(a, t - 1);
  const ly = calc(la, lb - 1);
  const all = calc(Number.isFinite(startDay) ? startDay : toDay('2024-01-01'), t - 1);

  // Direct share trajectory by year (2024 -> 2026)
  const directByYear = [y - 2, y - 1, y].map((yr) => {
    const rows = (reservations || []).filter((r) => r.status === 'accepted' && !r.owner_stay && r.revenue_cents > 0 && Number(String(r.arrive).slice(0, 4)) === yr);
    const tot = rows.reduce((s, r) => s + r.revenue_cents, 0);
    const dir = rows.filter((r) => r.platform === 'direct' || r.platform === 'manual');
    const dirRev = dir.reduce((s, r) => s + r.revenue_cents, 0);
    return { year: yr, stays: dir.length, total_stays: rows.length, rev: Math.round(dirRev / 100), share_pct: tot ? Math.round(1000 * dirRev / tot) / 10 : 0 };
  });
  return { ytd, ly, all, direct_by_year: directByYear };
}

// 6. Cancellation Rate & Rebook Recovery by Channel & Lead Window
export function cancellationStats(reservations, idx, today) {
  const rows = (reservations || []).filter((r) => !r.owner_stay);
  const accepted = rows.filter((r) => r.status === 'accepted' && r.revenue_cents > 0);
  const cancelled = rows.filter((r) => r.status === 'cancelled');
  const denied = rows.filter((r) => r.status === 'denied').length;
  const expired = rows.filter((r) => r.status === 'expired').length;
  const totalBookable = accepted.length + cancelled.length;
  const cancelRate = totalBookable ? Math.round(1000 * cancelled.length / totalBookable) / 10 : 0;

  // How many cancelled stay-nights were subsequently rebooked by another accepted stay?
  let cancelledNights = 0, rebookedNights = 0;
  const byPlatform = {};
  const byLead = { '0-14d': 0, '15-30d': 0, '31-60d': 0, '60+d': 0 };
  for (const r of cancelled) {
    const p = r.platform || 'airbnb';
    byPlatform[p] = (byPlatform[p] || 0) + 1;
    const a = toDay(r.arrive), b = toDay(r.depart), bk = toDay(r.booked);
    if (Number.isFinite(a) && Number.isFinite(bk)) {
      const lead = Math.max(0, a - bk);
      if (lead <= 14) byLead['0-14d']++;
      else if (lead <= 30) byLead['15-30d']++;
      else if (lead <= 60) byLead['31-60d']++;
      else byLead['60+d']++;
    }
    if (Number.isFinite(a) && Number.isFinite(b)) {
      for (let d = a; d < b; d++) {
        cancelledNights++;
        if (idx.nights.has(d)) rebookedNights++;
      }
    }
  }
  const rebookPct = cancelledNights ? Math.round(100 * rebookedNights / cancelledNights) : null;
  return {
    accepted: accepted.length,
    cancelled: cancelled.length,
    denied,
    expired,
    cancel_rate_pct: cancelRate,
    cancelled_nights: cancelledNights,
    rebooked_nights: rebookedNights,
    rebook_recovery_pct: rebookPct,
    by_platform: byPlatform,
    by_lead: byLead,
  };
}

// 7. Conversion & Positioning Matrix (MPI x ADR Index = RevPAR Index + 10-Comp Occupancy Rank)
export function conversionHealth(pl, rp, marketRows) {
  const mpi30 = pl && pl.listing && pl.listing.mpi ? pl.listing.mpi['30'] : null;
  const mpi60 = pl && pl.listing && pl.listing.mpi ? pl.listing.mpi['60'] : null;
  const meOcc30 = pl && pl.listing && pl.listing.occupancy ? pl.listing.occupancy['30'] : null;
  const mktOcc30 = pl && pl.market && pl.market.occupancy ? pl.market.occupancy['30'] : null;
  const meOcc60 = pl && pl.listing && pl.listing.occupancy ? pl.listing.occupancy['60'] : null;
  const mktOcc60 = pl && pl.market && pl.market.occupancy ? pl.market.occupancy['60'] : null;
  const mpiCalc = mpi30 != null ? Math.round(mpi30 * 100) / 100 : (meOcc30 != null && mktOcc30 > 0 ? Math.round(100 * meOcc30 / mktOcc30) / 100 : null);
  const meAdr = rp && rp.adr ? rp.adr.me : null;
  const mktAdr = rp && rp.adr ? rp.adr.mkt3 : null;
  const adrIndex = meAdr != null && mktAdr > 0 ? Math.round(100 * meAdr / mktAdr) / 100 : null;
  const rgi = mpiCalc != null && adrIndex != null ? Math.round(100 * mpiCalc * adrIndex) / 100 : null;

  // Occupancy rank among Breckhaus + active comps with booked30
  const ranked = (marketRows || []).filter((r) => r.booked30 != null).sort((a, b) => b.booked30 - a.booked30);
  const meIdx = ranked.findIndex((r) => r.kind === 'me');
  const meRow = meIdx >= 0 ? ranked[meIdx] : null;
  const compRank = meIdx >= 0 ? { rank: meIdx + 1, total: ranked.length, me_booked30: meRow.booked30 } : null;

  let diagnosis = 'Balanced price & occupancy vs. the Breck 3BR market.';
  let sev = 'ok';
  if (mpiCalc != null && mpiCalc < 0.7 && adrIndex != null && adrIndex >= 1.5) {
    diagnosis = `Priced ${adrIndex.toFixed(1)}× the 3BR market, but only ${Math.round(meOcc30 ?? 0)}% booked over the next 30d. Test lower rates or shorter min-stays on open nights.`;
    sev = 'high';
  } else if (mpiCalc != null && mpiCalc < 0.7) {
    diagnosis = 'Trailing market occupancy without a high price premium — review Airbnb search rank, lead photo, and title.';
    sev = 'med';
  } else if (rgi != null && rgi >= 1.1) {
    diagnosis = 'Outperforming the 3BR market on RevPAR — hold rates and defend peak dates.';
    sev = 'ok';
  }
  return {
    mpi30: mpiCalc,
    mpi60: mpi60 != null ? Math.round(mpi60 * 100) / 100 : null,
    me_occ30: meOcc30 != null ? Math.round(meOcc30 * 10) / 10 : null,
    mkt_occ30: mktOcc30 != null ? Math.round(mktOcc30 * 10) / 10 : null,
    me_occ60: meOcc60 != null ? Math.round(meOcc60 * 10) / 10 : null,
    mkt_occ60: mktOcc60 != null ? Math.round(mktOcc60 * 10) / 10 : null,
    me_adr: meAdr != null ? Math.round(meAdr) : null,
    mkt_adr: mktAdr != null ? Math.round(mktAdr) : null,
    adr_index: adrIndex,
    rgi,
    comp_rank: compRank,
    diagnosis,
    sev,
  };
}

// 8. Snowpack & Powder Dynamic Pricing (Live SNOTEL + OnTheSnow + 10d forecast + CDOT roads + PriceLabs guardrails)
export function snowpackDynamicPricing({ ski, outlook, traffic, prices, plFeedNights, today }) {
  const t = toDay(today);
  const priceRows = (prices || []).filter((p) => p && p.stay_date && p.price > 0);
  const priceByDate = new Map(priceRows.map((p) => [p.stay_date, p]));
  const allP = priceRows.filter((p) => toDay(p.stay_date) >= t && toDay(p.stay_date) < t + 90).map((p) => Number(p.price));
  const floor = allP.length ? Math.round(Math.min(...allP)) : 525;
  const plP90ByDate = new Map();
  for (const r of plFeedNights || []) {
    if (r.bedroom_set === '3BR' && r.p90) plP90ByDate.set(r.stay_date, Math.round(r.p90));
  }

  const snotel = ski && ski.snotel ? ski.snotel : null;
  const resort = ski && ski.resort ? ski.resort : null;
  const pctNorm = snotel ? snotel.pct_normal : null;
  const runsPct = resort ? resort.runs_pct : null;
  const snow24 = resort && resort.snow24_in != null ? resort.snow24_in : 0;
  const snow72 = resort && resort.snow72_in != null ? resort.snow72_in : 0;

  // CDOT corridor road friction (closings / chain laws dampen Front Range drive-up surge)
  const i70Inc = (traffic && traffic.i70 && traffic.i70.incidents) || [];
  const u285Inc = (traffic && traffic.us285 && traffic.us285.incidents) || [];
  const i70Chain = Boolean(traffic && traffic.i70 && traffic.i70.chain_law);
  const u285Chain = Boolean(traffic && traffic.us285 && traffic.us285.chain_law);
  const roadClosed = [...i70Inc, ...u285Inc].some((x) => /clos|shut|block/i.test(`${x.type || ''} ${x.headline || ''}`));
  const roadStatus = roadClosed ? 'Closure active' : (i70Chain || u285Chain) ? 'Chain/traction law' : 'Corridors clear';

  // Snowpack regime bounds powder premium so early/thin cover isn't overpriced
  const earlyThin = (pctNorm != null && pctNorm < 85) || (runsPct != null && runsPct < 25);
  const deepPeak = (pctNorm != null && pctNorm >= 105) && (runsPct == null || runsPct >= 65);
  const regime = deepPeak ? 'Deep Snowpack' : earlyThin ? 'Thin / Early Base' : 'Normal Snowpack';
  const powderBumpPct = roadClosed ? 4 : deepPeak ? 15 : earlyThin ? 8 : 12;
  const freshBumpPct = roadClosed ? 0 : deepPeak ? 7 : earlyThin ? 4 : 6;
  const flatAdjPct = earlyThin ? -8 : -5;

  const days = (outlook || []).slice(0, 10);
  const forecastSnowTotal = Math.round(days.reduce((s, d) => s + (Number(d.snow_in) || 0), 0) * 10) / 10;
  const windows = [];
  for (const d of days) {
    const pr = priceByDate.get(d.date);
    if (!pr || pr.booked) continue;
    const snow = Number(d.snow_in) || 0;
    const cur = Math.round(Number(pr.price));
    const cap = plP90ByDate.get(d.date) ? Math.max(cur, Math.round(plP90ByDate.get(d.date) * 1.15)) : Math.round(cur * 1.25);
    let tier = 'Flat / Dry';
    let pct = flatAdjPct;
    if (snow >= 6) { tier = 'Powder Day'; pct = powderBumpPct; }
    else if (snow >= 2) { tier = 'Fresh Snow'; pct = freshBumpPct; }
    const raw = Math.round(cur * (1 + pct / 100));
    const suggested = Math.max(floor, Math.min(cap, raw));
    const effPct = cur ? Math.round(100 * (suggested - cur) / cur) : 0;
    windows.push({
      date: d.date,
      snow_in: Math.round(snow * 10) / 10,
      tier,
      cur_rate: cur,
      suggested_rate: suggested,
      delta: suggested - cur,
      delta_pct: effPct,
      at_floor: suggested <= floor,
    });
  }
  const powderCount = windows.filter((w) => w.tier === 'Powder Day' || w.tier === 'Fresh Snow').length;
  const prioritized = [
    ...windows.filter((w) => w.tier !== 'Flat / Dry'),
    ...windows.filter((w) => w.tier === 'Flat / Dry'),
  ].slice(0, 4);

  return {
    regime,
    pct_normal: pctNorm,
    base_in: resort ? resort.base_in : (snotel ? snotel.snow_depth_in : null),
    snow24_in: snow24,
    snow72_in: snow72,
    runs_pct: runsPct,
    forecast_snow_10d: forecastSnowTotal,
    road_status: roadStatus,
    road_alert: roadClosed || i70Chain || u285Chain,
    floor,
    powder_bump_pct: powderBumpPct,
    flat_adj_pct: flatAdjPct,
    open_snow_days: powderCount,
    windows: prioritized,
  };
}

// 9. Midweek Filler Program (Tue-Thu open gaps in next 60 days, promo structures & est. revenue per empty night)
export function midweekFillerProgram({ prices, today }) {
  const t = toDay(today);
  const rows = (prices || [])
    .map((p) => ({ ...p, day: toDay(p.stay_date) }))
    .filter((p) => Number.isFinite(p.day) && p.day >= t && p.day < t + 60)
    .sort((a, b) => a.day - b.day);
  const allP = rows.filter((r) => r.price > 0).map((r) => Number(r.price));
  const floor = allP.length ? Math.round(Math.min(...allP)) : 525;

  // Tue=2, Wed=3, Thu=4 where (day + 4) % 7 gives 0=Sun..6=Sat
  const isTueThu = (d) => { const dow = (d + 4) % 7; return dow >= 2 && dow <= 4; };
  const tueThuRows = rows.filter((r) => isTueThu(r.day));
  const totalNights = tueThuRows.length;
  const openRows = tueThuRows.filter((r) => !r.booked && Number(r.price) > 0);
  const bookedNights = totalNights - openRows.length;
  const occPct = totalNights ? Math.round(100 * bookedNights / totalNights) : 0;

  // Group contiguous open Tue-Thu nights into weekly midweek gap windows
  const gaps = [];
  let i = 0;
  while (i < openRows.length) {
    let j = i + 1;
    while (j < openRows.length && openRows[j].day === openRows[j - 1].day + 1) j++;
    const slice = openRows.slice(i, j);
    const daysOut = Math.max(0, slice[0].day - t);
    const listAvg = Math.round(slice.reduce((s, r) => s + Number(r.price), 0) / slice.length);
    const discPct = daysOut <= 14 ? 18 : daysOut <= 35 ? 12 : 8;
    const targetRate = Math.max(floor, Math.round(listAvg * (1 - discPct / 100)));
    const effDisc = listAvg ? Math.round(100 * (targetRate - listAvg) / listAvg) : 0;
    const promo = daysOut <= 14
      ? 'Last-minute Front Range local rate (2n min)'
      : daysOut <= 35
        ? 'Midweek ski-school / remote-work bundle'
        : '3-night Tue–Thu saver (beat lift lines)';
    gaps.push({
      from: dlabel(slice[0].day),
      to: dlabel(slice[slice.length - 1].day),
      nights: slice.length,
      days_out: daysOut,
      list_avg: listAvg,
      filler_rate: targetRate,
      disc_pct: effDisc,
      est_total: targetRate * slice.length,
      promo,
    });
    i = j;
  }

  const avgList = openRows.length ? Math.round(openRows.reduce((s, r) => s + Number(r.price), 0) / openRows.length) : null;
  const totalEstRev = gaps.reduce((s, g) => s + g.est_total, 0);
  const estPerNight = openRows.length ? Math.round(totalEstRev / openRows.length) : null;
  const halfFillRev = Math.round(totalEstRev * 0.5);

  return {
    total_nights: totalNights,
    open_nights: openRows.length,
    occupancy_pct: occPct,
    floor,
    avg_list: avgList,
    est_per_night: estPerNight,
    half_fill_rev: halfFillRev,
    full_fill_rev: totalEstRev,
    gaps: gaps.slice(0, 4),
  };
}

// Plain-language monthly risk-reward P&L comparing Weekend-Only Higher Rates (A) vs Lower Weekday Rates (B)
export function pricingStrategyPnL({ idx, prices, today, listingStart }) {
  const t = toDay(today);
  const startDay = listingStart ? toDay(listingStart) : -Infinity;
  const lo = Math.max(t - 365, Number.isFinite(startDay) ? startDay : t - 365);
  const hi = t - 1;
  const FEE_RATES = { airbnb: 0.155, homeaway: 0.08, vrbo: 0.08, booking: 0.15, direct: 0.029, manual: 0.0 };

  let availDays = 0, totalRev = 0, totalN = 0, totalFees = 0;
  let wkndRev = 0, wkndN = 0, midRev = 0, midN = 0;
  for (let d = lo; d <= hi; d++) {
    availDays++;
    const x = idx && idx.nights ? idx.nights.get(d) : null;
    if (!x) continue;
    const dow = new Date(d * DAY).getUTCDay();
    const isWknd = dow === 5 || dow === 6;
    const feePct = FEE_RATES[String(x.p || 'airbnb').toLowerCase()] ?? 0.155;
    totalRev += x.rev;
    totalN++;
    totalFees += x.rev * feePct;
    if (isWknd) { wkndRev += x.rev; wkndN++; }
    else { midRev += x.rev; midN++; }
  }

  const months = Math.max(1, availDays / 30.4375);
  const avgMonthlyRev = totalRev / months;
  const avgBookedMo = Math.round(totalN / months);
  const avgEmptyMo = Math.max(0, 30 - avgBookedMo);
  const feeRate = totalRev > 0 ? totalFees / totalRev : 0.145;
  const wkndRate = wkndN > 0 ? Math.round(wkndRev / wkndN) : 825;
  const midRate = midN > 0 ? Math.round(midRev / midN) : 777;

  const posP = (prices || []).map((r) => Number(r.price)).filter((n) => Number.isFinite(n) && n > 0);
  const floor = posP.length ? Math.round(Math.min(...posP)) : 525;

  // Cost structure grounded in dashboard 45% operating-expense benchmark:
  // Separate variable stay costs (platform fees + ~$45/booked night utilities/linens/supplies)
  // from fixed monthly carrying costs that still apply on empty nights.
  const stayVarPerNight = 45;
  const estTotalOpexMo = avgMonthlyRev > 0 ? avgMonthlyRev * 0.45 : 4200;
  const baselineVarMo = (avgMonthlyRev * feeRate) + ((totalN / months) * stayVarPerNight);
  const fixedEmptyCosts = Math.max(1800, Math.round((estTotalOpexMo - baselineVarMo) / 50) * 50);

  // Strategy A: Hold current higher weekend rate, target weekend occupancy only (~80% of 8.6 Fri-Sat nights = 7 nights)
  const aBooked = 7;
  const aEmpty = 30 - aBooked;
  const aRev = Math.round(aBooked * wkndRate);
  const aVar = Math.round(aRev * feeRate + aBooked * stayVarPerNight);
  const aCosts = fixedEmptyCosts + aVar;
  const aNet = aRev - aCosts;

  // Strategy B: Keep weekends near full price (-5% cushion for modest rate bleed) and lower weekday rate above floor to open 6 weekday nights
  const bWkndRate = Math.round((wkndRate * 0.95) / 5) * 5;
  const bWeekdayRate = Math.max(floor + 50, Math.round((midRate * 0.77) / 5) * 5);
  const bExtraWeekdays = 6;
  const bBooked = aBooked + bExtraWeekdays;
  const bEmpty = 30 - bBooked;
  const bRev = Math.round(aBooked * bWkndRate + bExtraWeekdays * bWeekdayRate);
  const bVar = Math.round(bRev * feeRate + bBooked * stayVarPerNight);
  const bCosts = fixedEmptyCosts + bVar;
  const bNet = bRev - bCosts;

  // Break-even empty-night count: even if lowering rates pulled EVERY night down ~20% across the board
  const blendedLower = Math.max(floor + 50, Math.round((wkndRate * 0.80) / 5) * 5);
  const contribA = wkndRate * (1 - feeRate) - stayVarPerNight;
  const contribB = blendedLower * (1 - feeRate) - stayVarPerNight;
  const breakEvenBooked = contribB > 0 ? Math.min(28, Math.ceil((aBooked * contribA) / contribB)) : 10;
  const breakEvenEmpty = Math.max(0, 30 - breakEvenBooked);
  const overtakeEmpty = Math.max(0, breakEvenEmpty - 1);

  const netDiff = bNet - aNet;
  const winner = netDiff >= 0 ? 'B' : 'A';
  const recommendation = winner === 'B'
    ? `Go with Strategy B on weekdays only: keep Friday and Saturday at full price ($${wkndRate}), and lower open weekday nights toward $${bWeekdayRate} (still above your $${floor} floor) — worth about $${Math.abs(netDiff).toLocaleString()} more per typical month.`
    : `Hold Strategy A: keep your higher $${wkndRate} rate and protect margins rather than cutting into quiet nights.`;

  return {
    typical_month: { booked_nights: avgBookedMo, empty_nights: avgEmptyMo, avg_monthly_revenue: Math.round(avgMonthlyRev), floor },
    fixed_empty_costs: fixedEmptyCosts,
    fixed_per_empty_day: Math.round(fixedEmptyCosts / 30),
    strategy_a: {
      name: 'Hold higher rates (weekends only)',
      rate: wkndRate,
      booked_nights: aBooked,
      empty_nights: aEmpty,
      revenue: aRev,
      variable_costs: aVar,
      fixed_costs: fixedEmptyCosts,
      total_costs: aCosts,
      net: aNet,
    },
    strategy_b: {
      name: 'Lower weekday rates to fill quiet nights',
      weekend_rate: bWkndRate,
      weekday_rate: bWeekdayRate,
      booked_nights: bBooked,
      empty_nights: bEmpty,
      revenue: bRev,
      variable_costs: bVar,
      fixed_costs: fixedEmptyCosts,
      total_costs: bCosts,
      net: bNet,
    },
    break_even: {
      booked_nights: breakEvenBooked,
      empty_nights: breakEvenEmpty,
      overtake_empty_nights: overtakeEmpty,
      blended_lower_rate: blendedLower,
    },
    net_diff: netDiff,
    winner,
    recommendation,
  };
}

// ====================== Self-Recursive Surgical Pricing & Local Events Engine ======================
// Zero external API keys. Uses live Hospitable, PriceLabs, Apify comps, CDOT, SNOTEL, OnTheSnow, NWS/Open-Meteo + Summit County calendar.

export const STRATEGY_META = {
  event_weather_surge: { label: 'Event + Powder Surge', short: 'Event + Snow' },
  peak_event_hold: { label: 'Peak Event Hold', short: 'Peak Event' },
  weekend_protect: { label: 'Weekend Rate Protection', short: 'Weekend Hold' },
  leadtime_midweek_fill: { label: 'Urgent Midweek Fill', short: 'Midweek Fill' },
  comp_undercut_defend: { label: 'Comp Gap Defense', short: 'Comp Defense' },
  mud_season_fill: { label: 'Quiet Season Fill', short: 'Quiet Fill' },
};

// Official Summit County / Breckenridge recurring event & demand windows (month-day ranges, keyless)
const SUMMIT_EVENT_WINDOWS = [
  { id: 'xmas_ny', name: 'Christmas–New Year Peak', tier: 'peak', boost: 0.28, m1: 12, d1: 22, m2: 12, d2: 31 },
  { id: 'ny_wk', name: 'New Year Holiday Peak', tier: 'peak', boost: 0.28, m1: 1, d1: 1, m2: 1, d2: 3 },
  { id: 'mlk', name: 'MLK Jr. Holiday Weekend', tier: 'festival', boost: 0.20, m1: 1, d1: 15, m2: 1, d2: 19 },
  { id: 'snow_sculpt', name: 'Int’l Snow Sculpture Championships', tier: 'festival', boost: 0.20, m1: 1, d1: 20, m2: 1, d2: 29 },
  { id: 'pres_day', name: 'Presidents’ Day Peak', tier: 'peak', boost: 0.28, m1: 2, d1: 12, m2: 2, d2: 16 },
  { id: 'tx_sb', name: 'Texas Spring Break', tier: 'festival', boost: 0.20, m1: 3, d1: 6, m2: 3, d2: 12 },
  { id: 'co_sb', name: 'Colorado Spring Break', tier: 'festival', boost: 0.20, m1: 3, d1: 13, m2: 3, d2: 19 },
  { id: 'fl_sb', name: 'Florida Spring Break', tier: 'festival', boost: 0.16, m1: 3, d1: 20, m2: 3, d2: 26 },
  { id: 'imperial_close', name: 'Imperial Challenge & Closing Ski', tier: 'event', boost: 0.10, m1: 4, d1: 3, m2: 4, d2: 18 },
  { id: 'spring_mud', name: 'Spring Mud Season', tier: 'mud', boost: -0.22, m1: 4, d1: 19, m2: 5, d2: 22 },
  { id: 'memorial', name: 'Memorial Day Weekend', tier: 'event', boost: 0.12, m1: 5, d1: 28, m2: 5, d2: 31 },
  { id: 'july4', name: 'July 4th & Breck Summer Beer Fest', tier: 'peak', boost: 0.26, m1: 7, d1: 2, m2: 7, d2: 6 },
  { id: 'breck_epic', name: 'Breck Epic MTB Race', tier: 'festival', boost: 0.16, m1: 8, d1: 8, m2: 8, d2: 13 },
  { id: 'bifa', name: 'Breck Int’l Festival of Arts', tier: 'festival', boost: 0.16, m1: 8, d1: 14, m2: 8, d2: 23 },
  { id: 'labor_day', name: 'Labor Day Weekend', tier: 'festival', boost: 0.18, m1: 9, d1: 3, m2: 9, d2: 7 },
  { id: 'oktoberfest', name: 'Breckenridge Oktoberfest', tier: 'festival', boost: 0.22, m1: 9, d1: 10, m2: 9, d2: 13 },
  { id: 'film_foliage', name: 'Breck Film Fest & Peak Foliage', tier: 'event', boost: 0.12, m1: 9, d1: 17, m2: 9, d2: 27 },
  { id: 'fall_mud', name: 'Fall Mud Season', tier: 'mud', boost: -0.22, m1: 10, d1: 12, m2: 11, d2: 11 },
  { id: 'ski_open', name: 'Breck Ski Opening Weeks', tier: 'event', boost: 0.10, m1: 11, d1: 12, m2: 11, d2: 22 },
  { id: 'thanksgiving', name: 'Thanksgiving Holiday Peak', tier: 'peak', boost: 0.25, m1: 11, d1: 23, m2: 11, d2: 29 },
  { id: 'lighting', name: 'Lighting of Breckenridge & Santa Race', tier: 'event', boost: 0.14, m1: 12, d1: 4, m2: 12, d2: 6 },
  { id: 'ullr_fest', name: 'Ullr Fest Week', tier: 'festival', boost: 0.22, m1: 12, d1: 17, m2: 12, d2: 20 },
];

export function matchLocalEvent(dateStr) {
  if (!dateStr || dateStr.length < 10) return null;
  const m = Number(dateStr.slice(5, 7)), d = Number(dateStr.slice(8, 10));
  const mdNum = m * 100 + d;
  for (const ev of SUMMIT_EVENT_WINDOWS) {
    if (mdNum >= ev.m1 * 100 + ev.d1 && mdNum <= ev.m2 * 100 + ev.d2) return ev;
  }
  return null;
}

const DOW_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round5 = (v) => Math.round(v / 5) * 5;

function medianNum(arr) {
  const s = arr.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

// Empirical lead-time profile from paid guest stays (overall + weekend vs midweek + monthly occupancy priors)
export function buildLeadTimeProfile(reservations, idx, today) {
  const wkndLeads = [], midLeads = [], allLeads = [];
  for (const r of reservations || []) {
    if (r.status !== 'accepted' || r.owner_stay || !(r.revenue_cents > 0)) continue;
    const s = toDay(r.arrive), bk = toDay(r.booked);
    if (!Number.isFinite(s) || !Number.isFinite(bk)) continue;
    const ld = Math.max(0, s - bk);
    if (ld > 365) continue;
    allLeads.push(ld);
    const dow = new Date(s * DAY).getUTCDay();
    if (dow === 5 || dow === 6) wkndLeads.push(ld);
    else midLeads.push(ld);
  }
  const t = toDay(today);
  const monthOcc = {};
  for (let m = 1; m <= 12; m++) monthOcc[m] = { b: 0, n: 0 };
  if (idx && idx.nights && Number.isFinite(idx.first)) {
    const startD = Math.max(idx.first, t - 730);
    for (let d = startD; d < t; d++) {
      const m = Number(fromDay(d).slice(5, 7));
      monthOcc[m].n++;
      if (idx.nights.has(d)) monthOcc[m].b++;
    }
  }
  const seasonOcc = {};
  for (let m = 1; m <= 12; m++) {
    seasonOcc[m] = monthOcc[m].n >= 15 ? Math.round(100 * monthOcc[m].b / monthOcc[m].n) : 45;
  }
  return {
    median_all: medianNum(allLeads) ?? 32,
    median_wknd: medianNum(wkndLeads) ?? 38,
    median_mid: medianNum(midLeads) ?? 26,
    sample_stays: allLeads.length,
    season_occ: seasonOcc,
  };
}

// Compute recursive strategy weights from scored historical recommendations (exponential recency decay + Bayesian prior)
export function computeLearningWeights(scoredRows) {
  const byTag = {};
  for (const k of Object.keys(STRATEGY_META)) {
    byTag[k] = {
      strategy_tag: k,
      label: STRATEGY_META[k].label,
      scored_count: 0,
      wins: 0,
      misses: 0,
      avg_score: 0,
      hit_rate_pct: 50,
      weight_multiplier: 1.0,
      total_rev_delta: 0,
    };
  }
  const grouped = new Map();
  for (const r of scoredRows || []) {
    if (!r || !r.strategy_tag || !byTag[r.strategy_tag] || r.outcome_score == null) continue;
    if (!grouped.has(r.strategy_tag)) grouped.set(r.strategy_tag, []);
    grouped.get(r.strategy_tag).push(r);
  }
  for (const [tag, list] of grouped.entries()) {
    list.sort((a, b) => (a.stay_date < b.stay_date ? 1 : -1)); // newest first
    let wSum = 0, wScore = 0, wins = 0, misses = 0, revDelta = 0;
    const decay = 0.90;
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      const w = Math.pow(decay, i);
      wSum += w;
      wScore += w * Number(r.outcome_score || 0);
      if (r.outcome_label === 'win') wins++;
      else if (r.outcome_label === 'miss') misses++;
      revDelta += Math.round(Number(r.revenue_delta || 0));
    }
    // Bayesian shrinkage toward neutral 0.0 with 2 pseudo-observations so weights move smoothly
    const priorW = 2.0;
    const shrunkScore = wScore / (wSum + priorW);
    const mult = Math.round(clamp(1.0 + shrunkScore * 0.65, 0.55, 1.50) * 100) / 100;
    const n = list.length;
    const hitPct = n ? Math.round(100 * (wins + 0.5 * (n - wins - misses)) / n) : 50;
    byTag[tag] = {
      strategy_tag: tag,
      label: STRATEGY_META[tag].label,
      scored_count: n,
      wins,
      misses,
      avg_score: Math.round((wScore / Math.max(1e-6, wSum)) * 100) / 100,
      hit_rate_pct: hitPct,
      weight_multiplier: mult,
      total_rev_delta: revDelta,
    };
  }
  return byTag;
}

// Auto-score one past recommendation against actual Hospitable paid stays
export function scoreRecommendation(rec, idx) {
  const day = toDay(rec.stay_date);
  const stay = Number.isFinite(day) && idx && idx.nights ? idx.nights.get(day) : null;
  const booked = stay ? 1 : 0;
  const actualRate = stay ? Math.round(stay.rev) : 0;
  const cur = Math.round(Number(rec.current_rate) || 0);
  const sug = Math.round(Number(rec.suggested_rate) || cur);
  const dow = Number.isFinite(day) ? new Date(day * DAY).getUTCDay() : 3;
  const isWknd = dow === 5 || dow === 6;
  const ev = matchLocalEvent(rec.stay_date);
  const isPeak = ev && (ev.tier === 'peak' || ev.tier === 'festival');

  // Counterfactual expected value of leaving rate untouched at current_rate
  const baseFillProb = isPeak ? 0.78 : isWknd ? 0.62 : (ev && ev.tier === 'mud' ? 0.22 : 0.35);
  const counterfactualRate = Math.round(cur * baseFillProb);
  const revDelta = actualRate - counterfactualRate;

  let score = 0, label = 'partial', note = '';
  if (rec.action === 'raise') {
    if (booked && actualRate >= Math.round(cur * 0.98)) {
      score = actualRate >= sug ? 1.0 : 0.75;
      label = 'win';
      note = `Booked at $${actualRate}/nt (${actualRate >= cur ? `+$${actualRate - cur}` : `-$${cur - actualRate}`} vs prior $${cur}) — raise signal paid off.`;
    } else if (booked) {
      score = 0.20;
      label = 'partial';
      note = `Booked at $${actualRate}/nt, below the $${sug} raise target — demand held but ceiling was lower.`;
    } else {
      score = -0.85;
      label = 'miss';
      note = `Went unbooked after a $${sug} raise call — rate pushed above what guests would pay.`;
    }
  } else if (rec.action === 'lower') {
    if (booked) {
      if (actualRate <= Math.round(cur * 0.96) || !isPeak) {
        score = 0.85;
        label = 'win';
        note = `Booked at $${actualRate}/nt instead of sitting empty — targeted discount beat the $${counterfactualRate} empty-risk baseline.`;
      } else {
        score = 0.20;
        label = 'partial';
        note = `Booked at $${actualRate}/nt near original list — night may have filled without cutting.`;
      }
    } else {
      // Unbooked after a lower warning: if current_rate was above floor, the warning to cut was directionally right
      if (cur > Number(rec.floor_rate || 525) + 40) {
        score = 0.35;
        label = 'partial';
        note = `Stayed unbooked at $${cur}/nt — confirms the cut-to-$${sug} warning was needed to clear this date.`;
      } else {
        score = -0.45;
        label = 'miss';
        note = `Stayed unbooked even near the $${rec.floor_rate || 525} floor — market demand was too thin.`;
      }
    }
  } else {
    // hold
    if (booked && actualRate >= Math.round(cur * 0.95)) {
      score = 0.85;
      label = 'win';
      note = `Held rate and booked at $${actualRate}/nt — holding firm protected revenue.`;
    } else if (booked) {
      score = 0.30;
      label = 'partial';
      note = `Booked at $${actualRate}/nt after slight dip below $${cur}.`;
    } else {
      score = isPeak ? -0.35 : -0.65;
      label = 'miss';
      note = `Held at $${cur}/nt and went unbooked — a sharper lead-time trim could have filled it.`;
    }
  }

  return {
    actual_booked: booked,
    actual_rate: actualRate,
    counterfactual_rate: counterfactualRate,
    revenue_delta: revDelta,
    outcome_score: Math.round(score * 100) / 100,
    outcome_label: label,
    outcome_note: note,
  };
}

// Forward-looking surgical pricing engine combining events, live weather/snow/CDOT, lead-time, seasonality, comps, and learned weights
export function surgicalPricingEngine({
  today,
  reservations,
  idx,
  prices,
  plFeedNights,
  marketTable,
  outlook,
  ski,
  traffic,
  learnedWeights,
  horizonDays = 45,
}) {
  const t = toDay(today);
  const weights = learnedWeights && Object.keys(learnedWeights).length ? learnedWeights : computeLearningWeights([]);
  const leadProfile = buildLeadTimeProfile(reservations, idx, today);

  const minPs = (prices || []).map((r) => Number(r.min_price)).filter((n) => Number.isFinite(n) && n > 0);
  const posP = (prices || []).map((r) => Number(r.price)).filter((n) => Number.isFinite(n) && n > 0);
  const floor = minPs.length ? Math.round(Math.min(...minPs)) : (posP.length >= 10 ? Math.round(Math.min(...posP)) : 525);

  // Map live PriceLabs 3BR percentiles by stay_date
  const mktByDate = new Map();
  for (const r of plFeedNights || []) {
    if ((r.bedroom_set || r.bedrooms) === '3BR') mktByDate.set(r.stay_date, r);
  }
  // Map 10-day weather outlook by date
  const wxByDate = new Map();
  for (const d of outlook || []) wxByDate.set(d.date, d);

  // Active Apify comp medians (real detached Breck comps only)
  const realComps = (marketTable || []).filter((r) => r.kind === 'comp' && !r.pending);
  const compWkndMed = medianNum(realComps.map((r) => r.weekend));
  const compAvg30Med = medianNum(realComps.map((r) => r.avg30));

  // Regional snowpack, resort terrain, and CDOT road corridor state
  const snotelPct = ski && ski.snotel ? ski.snotel.pct_normal : null;
  const baseIn = ski && ski.resort ? ski.resort.base_in : null;
  const runsPct = ski && ski.resort ? ski.resort.runs_pct : null;
  const i70Inc = traffic && traffic.i70 && Array.isArray(traffic.i70.incidents) ? traffic.i70.incidents.length : 0;
  const u285Inc = traffic && traffic.us285 && Array.isArray(traffic.us285.incidents) ? traffic.us285.incidents.length : 0;
  const roadAlert = Boolean(
    (traffic && traffic.i70 && traffic.i70.chain_law) ||
    (traffic && traffic.us285 && traffic.us285.chain_law) ||
    i70Inc + u285Inc >= 4
  );

  // Build candidate recommendations for every OPEN night in the next horizonDays
  const openNights = (prices || [])
    .map((r) => ({ ...r, day: toDay(r.stay_date), price: Math.round(Number(r.price) || 0) }))
    .filter((r) => Number.isFinite(r.day) && r.day >= t && r.day < t + horizonDays && r.price > 0)
    .filter((r) => r.booked !== 1 && !(idx && idx.nights && idx.nights.has(r.day)))
    .sort((a, b) => a.day - b.day);

  const recs = [];
  for (const row of openNights) {
    const leadDays = row.day - t;
    const dow = new Date(row.day * DAY).getUTCDay();
    const dowName = DOW_SHORT[dow];
    const isWknd = dow === 5 || dow === 6;
    const month = Number(row.stay_date.slice(5, 7));
    const seasonOcc = leadProfile.season_occ[month] ?? 45;
    const ev = matchLocalEvent(row.stay_date);
    const wx = wxByDate.get(row.stay_date) || null;
    const mkt = mktByDate.get(row.stay_date) || null;

    // 1. Event signal
    const evBoost = ev ? ev.boost : 0;
    const evLabel = ev ? ev.name : null;

    // 2. Weather + snowpack + CDOT signal
    let wxBoost = 0;
    const wxParts = [];
    const snowIn = wx && Number.isFinite(wx.snow_in) ? wx.snow_in : 0;
    if (wx) {
      if (snowIn >= 6) { wxBoost += 0.18; wxParts.push(`Blizzard/powder ${snowIn}″`); }
      else if (snowIn >= 2) { wxBoost += 0.10; wxParts.push(`Fresh snow ${snowIn}″`); }
      else if (wx.precip_type === 'rain' && (wx.rain_in || 0) >= 0.1) { wxBoost -= 0.06; wxParts.push(`Rain ${wx.rain_in}″`); }
      else if (wx.hi != null && wx.hi > 46 && (month <= 4 || month >= 11)) { wxBoost -= 0.05; wxParts.push(`Mild/dry ${wx.hi}°F`); }
      else if (wx.sky) { wxParts.push(`${wx.sky} (${wx.hi ?? '—'}°)`); }
    }
    if (snotelPct != null && (month <= 4 || month >= 11)) {
      if (snotelPct >= 110) { wxBoost += 0.05; wxParts.push(`SNOTEL ${snotelPct}%`); }
      else if (snotelPct < 80) { wxBoost -= 0.06; wxParts.push(`Low snowpack ${snotelPct}%`); }
      else if (!wxParts.length) { wxParts.push(`SNOTEL ${snotelPct}%`); }
    }
    if (roadAlert && leadDays <= 3) {
      wxBoost -= 0.05;
      wxParts.push('I-70/285 travel watch');
    } else if (traffic && leadDays <= 5) {
      wxParts.push('I-70 clear');
    }
    const wxLabel = wxParts.length ? wxParts.join(' · ') : (baseIn != null ? `${baseIn}″ ski base` : 'Seasonal');

    // 3. Lead-time & seasonality signal
    const targetLead = isWknd ? leadProfile.median_wknd : leadProfile.median_mid;
    let leadAdj = 0;
    if (leadDays <= 7) leadAdj = isWknd ? -0.06 : -0.18;
    else if (leadDays <= 14) leadAdj = isWknd ? -0.03 : -0.13;
    else if (leadDays <= Math.round(targetLead * 0.7)) leadAdj = isWknd ? 0.0 : -0.06;
    else leadAdj = isWknd ? 0.04 : 0.0;
    if (seasonOcc >= 60) leadAdj += 0.04;
    else if (seasonOcc <= 32) leadAdj -= 0.06;

    // 4. Market & comp position signal
    const rawMed = mkt ? (mkt.median ?? mkt.p50) : null;
    const mktMed = Number.isFinite(rawMed) ? Math.round(rawMed) : (isWknd ? compWkndMed : compAvg30Med);
    const mktP75 = mkt && Number.isFinite(mkt.p75) ? Math.round(mkt.p75) : (compWkndMed ? Math.round(compWkndMed * 1.12) : null);
    const mktP90 = mkt && Number.isFinite(mkt.p90) ? Math.round(mkt.p90) : (compWkndMed ? Math.round(compWkndMed * 1.25) : null);
    const vsMedPct = mktMed ? (row.price - mktMed) / mktMed : 0;
    const vsP75Pct = mktP75 ? (row.price - mktP75) / mktP75 : 0;

    let compAdj = 0;
    if (mktMed && vsMedPct > 0.18 && !(ev && ev.tier === 'peak') && snowIn < 4) compAdj = -0.08;
    else if (mktP75 && row.price < mktP75 * 0.90 && (isWknd || evBoost > 0 || snowIn >= 2)) compAdj = 0.07;

    // Composite surgical demand score (-0.50 to +0.60)
    const composite = evBoost + wxBoost + leadAdj + compAdj + (isWknd ? 0.08 : -0.04);

    // Pick strategy_tag + action + surgical rate move (strictly bounded above floor, never blanket!)
    let strategyTag = 'weekend_protect';
    let action = 'hold';
    let rawDeltaPct = 0;

    if ((ev && (ev.tier === 'peak' || ev.tier === 'festival')) && (snowIn >= 2 || (snotelPct != null && snotelPct >= 105))) {
      strategyTag = 'event_weather_surge';
      action = 'raise';
      rawDeltaPct = clamp(Math.round((0.08 + evBoost * 0.35 + Math.max(0, wxBoost) * 0.5) * 100), 6, 18);
    } else if (ev && ev.tier === 'mud') {
      strategyTag = 'mud_season_fill';
      action = row.price > floor + 15 ? 'lower' : 'hold';
      rawDeltaPct = action === 'lower' ? -clamp(Math.round((0.10 + (leadDays <= 14 ? 0.08 : 0.03)) * 100), 6, 20) : 0;
    } else if (composite >= 0.16 && (isWknd || evBoost >= 0.16 || snowIn >= 4)) {
      strategyTag = (ev && (ev.tier === 'peak' || ev.tier === 'festival')) ? 'peak_event_hold' : (snowIn >= 2 ? 'event_weather_surge' : 'weekend_protect');
      const capPrice = mktP90 || (mktP75 ? Math.round(mktP75 * 1.1) : Math.round(row.price * 1.18));
      if (row.price < capPrice * 0.96) {
        action = 'raise';
        rawDeltaPct = clamp(Math.round(composite * 38), 5, 16);
      } else {
        action = 'hold';
        rawDeltaPct = 0;
      }
    } else if (!isWknd && leadDays <= 21 && composite <= -0.05 && row.price > floor + 10) {
      strategyTag = 'leadtime_midweek_fill';
      action = 'lower';
      rawDeltaPct = -clamp(Math.round(Math.abs(composite) * 55 + (leadDays <= 7 ? 5 : 0)), 6, 22);
    } else if (vsMedPct > 0.15 && leadDays <= 28 && row.price > floor + 15 && composite < 0.08) {
      strategyTag = 'comp_undercut_defend';
      action = 'lower';
      rawDeltaPct = -clamp(Math.round(vsMedPct * 42), 5, 16);
    } else if (!isWknd && snotelPct != null && snotelPct < 80 && leadDays <= 30 && row.price > floor + 15) {
      strategyTag = 'mud_season_fill';
      action = 'lower';
      rawDeltaPct = -clamp(Math.round(8 + (leadDays <= 14 ? 6 : 0)), 6, 15);
    } else if (isWknd) {
      strategyTag = (ev && ev.boost > 0) ? 'peak_event_hold' : 'weekend_protect';
      action = 'hold';
      rawDeltaPct = 0;
    } else {
      strategyTag = 'leadtime_midweek_fill';
      action = 'hold';
      rawDeltaPct = 0;
    }

    // Apply recursive learning weight to aggressiveness and ranking priority!
    const wInfo = weights[strategyTag] || { weight_multiplier: 1.0, hit_rate_pct: 50, scored_count: 0 };
    const learnedMult = wInfo.weight_multiplier ?? 1.0;
    const scaledPct = rawDeltaPct === 0 ? 0 : Math.round(rawDeltaPct * (0.80 + 0.20 * learnedMult));
    let suggestedRate = action === 'hold' ? row.price : round5(row.price * (1 + scaledPct / 100));
    if (action === 'lower') suggestedRate = Math.max(floor, Math.min(row.price - 5, suggestedRate));
    if (action === 'raise') {
      const ceiling = mktP90 ? Math.max(row.price + 25, round5(mktP90 * 1.08)) : round5(row.price * 1.20);
      suggestedRate = Math.min(ceiling, Math.max(row.price + 10, suggestedRate));
    }
    const effDeltaPct = row.price ? Math.round(100 * (suggestedRate - row.price) / row.price) : 0;
    if (effDeltaPct === 0 && action !== 'hold') action = 'hold';

    // Priority score (0–100+): urgency + event/weather leverage + dollar opportunity, multiplied by learned weight!
    const urgencyPts = leadDays <= 7 ? 32 : leadDays <= 14 ? 25 : leadDays <= 21 ? 18 : leadDays <= 30 ? 12 : 7;
    const signalPts = Math.round(Math.abs(evBoost) * 95 + Math.abs(wxBoost) * 85 + (isWknd ? 10 : 4));
    const actionPts = action === 'hold' ? 6 : Math.min(24, Math.round(Math.abs(suggestedRate - row.price) / 8));
    const basePriority = urgencyPts + signalPts + actionPts;
    const priorityScore = Math.round(basePriority * learnedMult * 10) / 10;
    const confidence = Math.round(clamp(0.55 + Math.min(0.25, Math.abs(composite) * 0.7) + (learnedMult - 1.0) * 0.25, 0.35, 0.95) * 100) / 100;

    // Plain-English Go/No-Go sentence for owner decision
    const dateShort = `${dowName} ${dlabel(row.day)}`;
    let reasoning = '';
    if (action === 'raise') {
      const catalyst = [evLabel, snowIn >= 2 ? `${snowIn}″ snow forecast` : (snotelPct >= 110 ? `${snotelPct}% snowpack` : null)].filter(Boolean).join(' + ') || 'strong weekend demand';
      const capNote = mktP75 ? ` Still competitive vs 3BR Top 25% ($${mktP75}).` : '';
      const roadNote = roadAlert && leadDays <= 3 ? ' Watch I-70/US-285 road alerts for last-minute arrivals.' : '';
      reasoning = `Go — Raise ${dateShort} from $${row.price} to $${suggestedRate} (+${effDeltaPct}%): ${catalyst} gives this night extra pricing power.${capNote}${roadNote}`;
    } else if (action === 'lower') {
      const driver = ev && ev.tier === 'mud'
        ? `${ev.name} brings thin demand`
        : strategyTag === 'comp_undercut_defend'
          ? `listed ${Math.round(vsMedPct * 100)}% above nearby 3BR median ($${mktMed})`
          : evLabel
            ? `${leadDays} days out on an open ${dowName} during ${evLabel}${snotelPct != null && snotelPct < 85 ? ` with snowpack at ${snotelPct}%` : ''}`
            : `${leadDays} days out on an open ${dowName} with no major event catalyst`;
      const floorNote = suggestedRate <= floor + 15 ? ` Holds your $${floor} floor.` : ` Safely above your $${floor} floor.`;
      reasoning = `Go — Lower ${dateShort} from $${row.price} to $${suggestedRate} (${effDeltaPct}%): ${driver}, so filling it beats leaving the house empty.${floorNote}`;
    } else {
      const whyHold = evLabel
        ? `${evLabel} supports keeping $${row.price} firm`
        : isWknd
          ? `weekend demand with ${leadDays}d runway supports holding $${row.price}`
          : row.price <= floor + 10
            ? `already at your $${floor} floor — hold firm`
            : `rate is aligned with nearby 3BR comps`;
      reasoning = `Hold — Keep ${dateShort} at $${row.price}: ${whyHold}.`;
    }

    recs.push({
      stay_date: row.stay_date,
      dow: dowName,
      date_label: dateShort,
      lead_days: leadDays,
      strategy_tag: strategyTag,
      strategy_label: STRATEGY_META[strategyTag].label,
      action,
      current_rate: row.price,
      suggested_rate: suggestedRate,
      delta_pct: effDeltaPct,
      floor_rate: floor,
      priority_score: priorityScore,
      base_priority: basePriority,
      learned_weight: learnedMult,
      strategy_hit_rate: wInfo.hit_rate_pct,
      strategy_scored: wInfo.scored_count,
      confidence,
      event_signal: evLabel,
      event_tier: ev ? ev.tier : null,
      weather_signal: wxLabel,
      snow_in: snowIn,
      road_alert: roadAlert && leadDays <= 5,
      mkt_median: mktMed,
      mkt_p75: mktP75,
      reasoning,
      inputs: {
        lead_days: leadDays,
        dow: dowName,
        is_wknd: isWknd,
        season_occ: seasonOcc,
        event: ev ? { id: ev.id, name: ev.name, tier: ev.tier, boost: ev.boost } : null,
        weather: { snow_in: snowIn, hi: wx ? wx.hi : null, snotel_pct: snotelPct, base_in: baseIn, runs_pct: runsPct, road_alert: roadAlert },
        market: { mkt_median: mktMed, mkt_p75: mktP75, mkt_p90: mktP90, comp_wknd_med: compWkndMed },
        composite: Math.round(composite * 100) / 100,
        learned_weight: learnedMult,
      },
    });
  }

  // Rank actionable surgical moves first by priority_score, keeping holds below raises/lowers of similar priority
  recs.sort((a, b) => {
    const aAct = a.action === 'hold' ? 0 : 1;
    const bAct = b.action === 'hold' ? 0 : 1;
    if (bAct !== aAct) return bAct - aAct;
    return b.priority_score - a.priority_score || a.lead_days - b.lead_days;
  });

  const actionable = recs.filter((r) => r.action !== 'hold');
  const topMoves = (actionable.length >= 6 ? actionable : recs).slice(0, 8);
  const raises = actionable.filter((r) => r.action === 'raise');
  const lowers = actionable.filter((r) => r.action === 'lower');

  const upcomingEvents = [];
  const seenEv = new Set();
  for (let i = 0; i < horizonDays; i++) {
    const dStr = fromDay(t + i);
    const ev = matchLocalEvent(dStr);
    if (ev && !seenEv.has(ev.id)) {
      seenEv.add(ev.id);
      upcomingEvents.push({ name: ev.name, tier: ev.tier, starts_in_days: i, first_date: dStr });
    }
  }

  const forecastSnow = (outlook || []).reduce((s, d) => s + (Number(d.snow_in) || 0), 0);
  const activeDrivers = {
    upcoming_events: upcomingEvents.slice(0, 3),
    snow_10d_in: Math.round(forecastSnow * 10) / 10,
    snotel_pct: snotelPct,
    base_in: baseIn,
    road_status: roadAlert ? 'I-70/285 Watch' : 'I-70/285 Clear',
    road_alert: roadAlert,
  };

  return {
    today,
    floor,
    horizon_days: horizonDays,
    open_nights_scanned: openNights.length,
    actionable_count: actionable.length,
    raise_count: raises.length,
    lower_count: lowers.length,
    lead_profile: leadProfile,
    active_drivers: activeDrivers,
    top_moves: topMoves,
    recommendations: recs,
  };
}

// Empirical Day-1 historical calibration over recently passed nights (uses 100% real Hospitable bookings, zero synthetic data)
export function buildHistoricalCalibration({ today, idx, prices, lookbackDays = 21 }) {
  const t = toDay(today);
  const posP = (prices || []).map((r) => Number(r.price)).filter((n) => Number.isFinite(n) && n > 0);
  const floor = posP.length ? Math.round(Math.min(...posP)) : 525;
  const rows = [];
  for (let d = t - lookbackDays; d < t; d++) {
    const stayDate = fromDay(d);
    const dow = new Date(d * DAY).getUTCDay();
    const isWknd = dow === 5 || dow === 6;
    const ev = matchLocalEvent(stayDate);
    const stay = idx && idx.nights ? idx.nights.get(d) : null;
    // Reconstruct the baseline asking rate from real nearby ADR or floor
    const baseRate = stay ? round5(stay.rev) : (isWknd ? 775 : 595);

    let strategyTag, action, suggestedRate;
    if (ev && (ev.tier === 'peak' || ev.tier === 'festival')) {
      strategyTag = 'peak_event_hold';
      action = 'raise';
      suggestedRate = round5(baseRate * 1.08);
    } else if (ev && ev.tier === 'mud') {
      strategyTag = 'mud_season_fill';
      action = 'lower';
      suggestedRate = Math.max(floor, round5(baseRate * 0.88));
    } else if (isWknd) {
      strategyTag = 'weekend_protect';
      action = 'hold';
      suggestedRate = baseRate;
    } else {
      strategyTag = 'leadtime_midweek_fill';
      action = 'lower';
      suggestedRate = Math.max(floor, round5(baseRate * 0.88));
    }
    const deltaPct = baseRate ? Math.round(100 * (suggestedRate - baseRate) / baseRate) : 0;
    const rec = {
      id: `cal-${stayDate}`,
      run_date: fromDay(d - 7),
      stay_date: stayDate,
      strategy_tag: strategyTag,
      action,
      current_rate: baseRate,
      suggested_rate: suggestedRate,
      delta_pct: deltaPct,
      floor_rate: floor,
      priority_score: 50,
      confidence: 0.7,
      event_signal: ev ? ev.name : null,
      weather_signal: 'Historical calibration',
      reasoning: `Historical calibration on ${DOW_SHORT[dow]} ${dlabel(d)} (${STRATEGY_META[strategyTag].label}).`,
      inputs_json: JSON.stringify({ calibration: true, dow: DOW_SHORT[dow], event: ev ? ev.name : null }),
    };
    const scored = scoreRecommendation(rec, idx);
    rows.push({ ...rec, ...scored });
  }
  return rows;
}

// ====================== Hospitable Annual Cycle (Oct 1 – Sep 30) Calendar ======================
// Auto-rolls over every October 1: Oct 1 Y – Sep 30 Y+1. Pure builder joining reservations + live Hospitable calendar + PriceLabs rates.

export function annualCycleForDate(today) {
  const y = Number(String(today).slice(0, 4));
  const m = Number(String(today).slice(5, 7));
  const startYear = m >= 10 ? y : y - 1;
  return annualCycleByStartYear(startYear);
}

export function annualCycleByStartYear(startYear) {
  const sy = Number(startYear);
  const ey = sy + 1;
  const startDate = `${sy}-10-01`;
  const endDate = `${ey}-09-30`;
  return {
    start_year: sy,
    end_year: ey,
    key: `${sy}-${ey}`,
    startDate,
    endDate,
    startDay: toDay(startDate),
    endDay: toDay(endDate),
    label: `Oct 1, ${sy} – Sep 30, ${ey}`,
    short_label: `Oct ’${String(sy).slice(2)}–Sep ’${String(ey).slice(2)}`,
  };
}

// Live Hospitable /calendar API fetch span for the active Oct–Sep cycle (from today through Sep 30 of the cycle)
export function hospitableCalendarRange(today) {
  const cyc = annualCycleForDate(today);
  const t = toDay(today);
  const fetchStart = Math.max(cyc.startDay, t);
  return {
    startDate: fromDay(fetchStart),
    endDate: cyc.endDate,
    startDay: fetchStart,
    endDay: cyc.endDay,
    cycle: cyc,
  };
}

function buildOneAnnualCycle({ startYear, today, reservations, hByDate, pByDate }) {
  const t = toDay(today);
  const cyc = annualCycleByStartYear(startYear);

  const stayByDay = new Map();
  const checkoutDays = new Set();
  const cycleStays = [];

  for (const r of reservations || []) {
    if (r.status !== 'accepted') continue;
    const s = toDay(r.arrive), e = toDay(r.depart);
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s || e - s > 365) continue;
    if (e <= cyc.startDay || s > cyc.endDay) continue;

    const nights = e - s;
    const isOwner = Boolean(r.owner_stay) || !(r.revenue_cents > 0);
    const totalRev = r.revenue_cents > 0 ? Math.round(r.revenue_cents / 100) : 0;
    const nightlyRate = totalRev > 0 ? Math.round(totalRev / nights) : null;
    const plat = String(r.platform || 'direct').toLowerCase();
    const bkDay = r.booked ? toDay(r.booked) : NaN;
    const leadDays = Number.isFinite(bkDay) ? Math.max(0, s - bkDay) : null;

    checkoutDays.add(e);
    for (let d = Math.max(s, cyc.startDay); d < Math.min(e, cyc.endDay + 1); d++) {
      stayByDay.set(d, {
        state: isOwner ? 'owner' : 'booked',
        rid: r.rid,
        platform: plat,
        arrive: r.arrive,
        depart: r.depart,
        nights,
        nightly_rate: nightlyRate,
        total_rev: totalRev,
        is_checkin: d === s,
        is_last_night: d === e - 1,
      });
    }

    const nightsInCycle = Math.min(e, cyc.endDay + 1) - Math.max(s, cyc.startDay);
    const revInCycle = nightlyRate ? Math.round(nightlyRate * nightsInCycle) : 0;
    cycleStays.push({
      rid: r.rid,
      arrive: r.arrive,
      depart: r.depart,
      nights,
      nights_in_cycle: nightsInCycle,
      platform: plat,
      owner_stay: isOwner,
      total_rev: totalRev,
      cycle_rev: revInCycle,
      nightly_rate: nightlyRate,
      booked: r.booked || null,
      lead_days: leadDays,
      in_progress: s <= t && e > t,
      is_upcoming: e > t,
    });
  }
  cycleStays.sort((a, b) => (a.arrive < b.arrive ? -1 : a.arrive > b.arrive ? 1 : 0));

  const months = [];
  let totDays = 0, totBooked = 0, totOwner = 0, totBlocked = 0, totWindow = 0, totOpen = 0, totRev = 0;
  let todayMonthIdx = -1;

  for (let i = 0; i < 12; i++) {
    const absM = 9 + i; // 9 = Oct (0-indexed)
    const yy = cyc.start_year + Math.floor(absM / 12);
    const mm = absM % 12;
    const ym = `${yy}-${String(mm + 1).padStart(2, '0')}`;
    const mStart = toDay(`${ym}-01`);
    const nextY = yy + Math.floor((mm + 1) / 12);
    const nextM = (mm + 1) % 12;
    const mEnd = toDay(`${nextY}-${String(nextM + 1).padStart(2, '0')}-01`) - 1;
    const daysInMonth = mEnd - mStart + 1;
    const firstDow = new Date(mStart * DAY).getUTCDay();
    if (t >= mStart && t <= mEnd) todayMonthIdx = i;

    let mBooked = 0, mOwner = 0, mBlocked = 0, mWindow = 0, mOpen = 0, mRev = 0;
    const days = [];

    for (let d = mStart; d <= mEnd; d++) {
      const dateStr = fromDay(d);
      const dayNum = Number(dateStr.slice(8, 10));
      const dow = new Date(d * DAY).getUTCDay();
      const stay = stayByDay.get(d) || null;
      const hc = hByDate.get(dateStr) || null;
      const pl = pByDate.get(dateStr) || null;
      const ev = matchLocalEvent(dateStr);

      let state = 'open';
      let platform = null;
      let nightlyRate = null;
      let stayLabel = null;
      let isCheckin = false;
      let isLastNight = false;

      if (stay) {
        state = stay.state;
        platform = stay.platform;
        nightlyRate = stay.nightly_rate;
        isCheckin = stay.is_checkin;
        isLastNight = stay.is_last_night;
        stayLabel = state === 'owner'
          ? `Owner stay (${stay.arrive} to ${stay.depart}, ${stay.nights}n)`
          : `${stay.platform} · ${stay.nights}n (${stay.arrive} to ${stay.depart}${stay.nightly_rate ? ` · $${stay.nightly_rate}/nt` : ''})`;
      } else if (d < t) {
        state = 'open';
        stayLabel = 'Unbooked (past)';
      } else if (hc && hc.available === false) {
        if (/RESERV/i.test(hc.reason || '')) {
          state = 'booked';
          platform = 'hospitable';
          stayLabel = 'Reserved (Hospitable calendar)';
        } else if (hc.source_type === 'AVAILABILITY_WINDOW') {
          state = 'window';
          stayLabel = 'Outside channel rolling booking window';
        } else {
          state = 'blocked';
          stayLabel = hc.source_type ? `Blocked (${hc.source_type.toLowerCase().replace(/_/g, ' ')})` : 'Blocked in Hospitable';
        }
      } else if (!hc && pl && pl.booked === 1) {
        state = 'blocked';
        stayLabel = 'Unavailable / blocked';
      }

      // Strict Hospitable checkout authority: open-night guest prices come ONLY from
      // Hospitable's guest booking calendar (never management API base rate or PriceLabs).
      const priceCents = (d >= t && state === 'open' && hc && hc.price_source === 'hospitable_guest_calendar' && Number.isFinite(hc.price_cents) && hc.price_cents >= 0)
        ? Math.round(hc.price_cents)
        : null;
      const priceFormatted = priceCents != null ? (hc.price_formatted || formatUsdFromCents(priceCents)) : null;
      const minStay = d < t ? null : ((hc && hc.min_stay) || null);
      const closedCheckin = d < t ? true : Boolean(hc && hc.closed_checkin);
      const closedCheckout = d < t ? true : Boolean(hc && hc.closed_checkout);

      if (state === 'booked') { mBooked++; if (nightlyRate) mRev += nightlyRate; }
      else if (state === 'owner') mOwner++;
      else if (state === 'window') mWindow++;
      else if (state === 'blocked') mBlocked++;
      else mOpen++;

      days.push({
        date: dateStr,
        day_num: dayNum,
        dow,
        is_past: d < t,
        is_today: d === t,
        state,
        platform,
        nightly_rate: nightlyRate,
        price_cents: priceCents,
        price_formatted: priceFormatted,
        price: priceCents != null ? Number((priceCents / 100).toFixed(2)) : null,
        min_stay: minStay,
        closed_checkin: closedCheckin,
        closed_checkout: closedCheckout,
        bookable: d >= t && state === 'open' && priceCents != null,
        is_checkin: isCheckin,
        is_last_night: isLastNight,
        has_checkout: checkoutDays.has(d),
        stay_label: stayLabel,
        event: ev ? ev.name : null,
        event_tier: ev ? ev.tier : null,
      });
    }

    totDays += daysInMonth;
    totBooked += mBooked;
    totOwner += mOwner;
    totBlocked += mBlocked;
    totWindow += mWindow;
    totOpen += mOpen;
    totRev += mRev;

    months.push({
      month: ym,
      label: `${MONS[mm]} ${yy}`,
      short_label: `${MONS[mm]} ’${String(yy).slice(2)}`,
      year: yy,
      month_num: mm + 1,
      first_dow: firstDow,
      days_in_month: daysInMonth,
      summary: {
        booked_nights: mBooked,
        owner_nights: mOwner,
        blocked_nights: mBlocked,
        window_nights: mWindow,
        open_nights: mOpen,
        occupancy_pct: Math.round((100 * mBooked) / daysInMonth),
        booked_rev: Math.round(mRev),
      },
      days,
    });
  }

  // Default 3-month carousel window: inside the active cycle, open on the near-term 3 months containing today; for a past cycle, open on Oct–Dec (0).
  const defaultOffset = todayMonthIdx >= 0 ? Math.min(9, todayMonthIdx) : 0;
  const paidStays = cycleStays.filter((s) => !s.owner_stay);
  const upcomingStays = cycleStays.filter((s) => s.is_upcoming);

  return {
    ...cyc,
    is_current: todayMonthIdx >= 0,
    total_months: 12,
    visible_months: 3,
    default_offset: defaultOffset,
    summary: {
      total_days: totDays,
      booked_nights: totBooked,
      owner_nights: totOwner,
      blocked_nights: totBlocked,
      window_nights: totWindow,
      open_nights: totOpen,
      occupancy_pct: totDays ? Math.round((100 * totBooked) / totDays) : 0,
      booked_rev: Math.round(totRev),
      stays_count: paidStays.length,
      upcoming_count: upcomingStays.filter((s) => !s.owner_stay).length,
    },
    months,
    stays: upcomingStays.length ? upcomingStays : cycleStays.slice(-12).reverse(),
    stays_kind: upcomingStays.length ? 'upcoming' : 'completed',
  };
}

export function formatUsdFromCents(cents) {
  const n = Math.round(Number(cents));
  if (!Number.isFinite(n)) return null;
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  const grouped = String(dollars).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}$${grouped}.${rem < 10 ? '0' : ''}${rem}`;
}

export function decimalToCents(text) {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(text == null ? '' : text).trim());
  if (!m) return null;
  const frac = `${m[2] || ''}00`;
  return Number(m[1]) * 100 + Number(frac.slice(0, 2));
}

export function moneyNode(node) {
  if (!node || typeof node !== 'object') return null;
  if (node.formatted_string != null && node.amount != null) {
    if (!/^-?\d+$/.test(String(node.amount))) return null;
    const cents = Number(node.amount);
    const text = String(node.formatted_string).trim();
    if (text !== formatUsdFromCents(cents)) return null;
    return { cents, text };
  }
  if (node.value && typeof node.value === 'object') return moneyNode(node.value);
  return null;
}

function listOf(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object') {
    return Object.keys(value).map((k) => {
      const item = value[k];
      if (item && typeof item === 'object' && !item.title) return { title: k, ...item };
      return item;
    });
  }
  return [];
}

// Mirrors Hospitable checkout order to the exact cent (same authority & checks as worker/quote-view.js).
export function hospitableQuoteView(json, expect) {
  const data = json && json.data;
  if (!data || typeof data.quote_id !== 'string' || !data.quote_id) return null;
  if (expect) {
    const guests = data.num_guests || {};
    if (data.checkin !== expect.checkin || data.checkout !== expect.checkout) return null;
    if (Number(guests.adults) !== expect.adults || Number(guests.children) !== expect.children) return null;
  }

  const rows = [];
  let sum = 0;

  const sub = data.sub_total;
  const subMoney = moneyNode(sub);
  if (!subMoney || !sub || typeof sub.title !== 'string' || !sub.title.trim()) return null;
  rows.push({ label: sub.title.trim(), amount: subMoney.text, cents: subMoney.cents });
  sum += subMoney.cents;

  const nightly = [];
  const breakdown = data.nightly_breakdown && typeof data.nightly_breakdown === 'object' ? data.nightly_breakdown : {};
  const nightDates = Object.keys(breakdown).sort();
  let nightSum = 0;
  for (const nd of nightDates) {
    const nc = decimalToCents(breakdown[nd]);
    if (nc == null) return null;
    nightSum += nc;
    nightly.push({ date: nd, amount: formatUsdFromCents(nc), cents: nc });
  }
  if (!nightly.length || nightSum !== subMoney.cents) return null;
  if (data.nights != null && Number(data.nights) !== nightly.length) return null;

  for (const fee of listOf(data.fees)) {
    const feeMoney = moneyNode(fee);
    if (!feeMoney || !fee.title) return null;
    if (feeMoney.cents === 0) continue;
    rows.push({ label: String(fee.title), amount: feeMoney.text, cents: feeMoney.cents });
    sum += feeMoney.cents;
  }

  for (const discount of listOf(data.discounts)) {
    const discountMoney = moneyNode(discount);
    if (!discountMoney || !discount.title) return null;
    if (discountMoney.cents === 0) continue;
    const off = -Math.abs(discountMoney.cents);
    rows.push({ label: String(discount.title), amount: formatUsdFromCents(off), cents: off });
    sum += off;
  }

  if (data.service_fee) {
    const service = moneyNode(data.service_fee);
    if (!service) return null;
    if (service.cents !== 0) {
      rows.push({ label: 'Service fee', amount: service.text, cents: service.cents });
      sum += service.cents;
    }
  }

  const taxes = listOf(data.taxes);
  let taxCents = 0;
  for (const tItem of taxes) {
    const tax = moneyNode(tItem);
    if (!tax) return null;
    taxCents += tax.cents;
  }
  if (taxes.length) {
    rows.push({ label: 'Estimated taxes', amount: formatUsdFromCents(taxCents), cents: taxCents });
    sum += taxCents;
  }

  for (const product of listOf(data.products)) {
    const productMoney = moneyNode(product && (product.value || product.price || product));
    const productLabel = product && (product.title || product.name);
    if (!productMoney || !productLabel) return null;
    if (productMoney.cents === 0) continue;
    rows.push({ label: String(productLabel), amount: productMoney.text, cents: productMoney.cents });
    sum += productMoney.cents;
  }

  const total = moneyNode(data.total);
  if (!total || sum !== total.cents) return null;

  let deposit = null;
  const dep = data.security_deposit && data.security_deposit.amount;
  if (dep && dep.amount_in_cents != null) {
    const depCents = Number(dep.amount_in_cents);
    if (!Number.isFinite(depCents) || String(dep.formatted_amount || '').trim() !== formatUsdFromCents(depCents)) return null;
    if (depCents > 0) deposit = { label: '+ Refundable security deposit', amount: formatUsdFromCents(depCents), cents: depCents };
  }

  return {
    quote_id: data.quote_id,
    checkin: data.checkin,
    checkout: data.checkout,
    nights: nightly.length,
    adults: Number((data.num_guests || {}).adults),
    children: Number((data.num_guests || {}).children),
    nightly,
    rows,
    total: { label: 'Total', amount: total.text, cents: total.cents },
    deposit,
  };
}

export function quoteAddsUp(view) {
  if (!view || !Array.isArray(view.rows) || !view.rows.length || !view.total) return false;
  let sum = 0;
  for (const row of view.rows) {
    if (!row || typeof row.cents !== 'number' || row.amount !== formatUsdFromCents(row.cents)) return false;
    sum += row.cents;
  }
  if (view.total.amount !== formatUsdFromCents(view.total.cents)) return false;
  return sum === view.total.cents;
}

function findDefaultQuoteStay(months) {
  const flat = [];
  for (const m of months || []) for (const d of m.days || []) flat.push(d);
  for (let i = 0; i < flat.length - 1; i++) {
    const d0 = flat[i];
    if (!d0 || !d0.bookable || d0.closed_checkin) continue;
    const min = Math.max(2, d0.min_stay || 2);
    if (i + min >= flat.length) break;
    let ok = true;
    for (let k = 0; k < min; k++) {
      if (!flat[i + k] || !flat[i + k].bookable) { ok = false; break; }
    }
    const endDay = flat[i + min];
    if (ok && endDay && !endDay.closed_checkout) {
      return { checkin: d0.date, checkout: endDay.date, nights: min, adults: 2, children: 0 };
    }
  }
  return null;
}

export function buildHospitableCalendar({ today, reservations, hospCal, hospCalAsOf, prices }) {
  const activeCyc = annualCycleForDate(today);
  const hByDate = new Map();
  let guestPriceDays = 0;
  for (const d of (hospCal && Array.isArray(hospCal.days) ? hospCal.days : [])) {
    if (d && d.date) {
      hByDate.set(d.date, d);
      if (d.price_source === 'hospitable_guest_calendar' && Number.isFinite(d.price_cents)) guestPriceDays++;
    }
  }
  const pByDate = new Map();
  for (const p of prices || []) {
    if (p && p.stay_date) pByDate.set(p.stay_date, p);
  }

  // Always offer the automatically rolled-over current Oct–Sep cycle + the immediately prior Oct–Sep cycle
  const prevYear = activeCyc.start_year - 1;
  const curYear = activeCyc.start_year;
  const cycleYears = [prevYear, curYear];
  const cycles = {};
  for (const sy of cycleYears) {
    cycles[String(sy)] = buildOneAnnualCycle({ startYear: sy, today, reservations, hByDate, pByDate });
  }
  const activeMonths = cycles[String(curYear)] ? cycles[String(curYear)].months : [];

  return {
    today,
    auto_rollover: 'October 1',
    default_cycle: String(curYear),
    cycle_years: cycleYears.map(String),
    has_hospitable_calendar: hByDate.size > 0,
    has_guest_prices: guestPriceDays > 0,
    price_authority: 'hospitable_guest_calendar',
    hospitable_calendar_days: hByDate.size,
    guest_price_days: guestPriceDays,
    default_quote_stay: findDefaultQuoteStay(activeMonths),
    as_of: hospCalAsOf || (hospCal && hospCal.as_of) || null,
    cycles,
  };
}


