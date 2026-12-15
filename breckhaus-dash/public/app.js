// Breckhaus owner dashboard: full-width cockpit layout, zero dead margins, live API feeds.
// Order: 1 Today (KPIs + Daily Brief & Consolidated Alerts) · 2 Calendar (Hospitable) · 3 Pricing Playbook · 4 Booking Pace & Health · 5 Market (10 Comps) · 6 Weather, Traffic & Ski · 7 Ideas.
const SECS = [
  ['top', 'Today'],
  ['calendar', 'Calendar'],
  ['pricing', 'Pricing Playbook'],
  ['pace', 'Pace & Health'],
  ['market', 'Market (10 Comps)'],
  ['outlook', 'Weather · Traffic · Ski'],
  ['ideas', 'Ideas'],
];
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const stripNeedsYes = (s) => String(s ?? '').replace(/\s*\(\s*needs\s+yes\s*\)/gi, '').replace(/,\s*needs\s+yes\b/gi, '').replace(/\bneeds\s+yes\b[:\s-]*/gi, '').replace(/\s{2,}/g, ' ').trim();
const L = (l) => (String(l || '').trim().toUpperCase() === 'REAL' ? '' : `<span class="tag t-${esc(String(l).split(' ')[0])}">${esc(l)}</span>`);
const usd = (n) => (n == null ? '—' : `$${Math.round(n).toLocaleString()}`);
const pct = (n) => (n == null ? '—' : `${Math.round(n)}%`);
const sgn = (n) => (n > 0 ? '+' : n < 0 ? '−' : '');
const dlt = (a, b) => { if (!b) return ''; const d = Math.round(100 * a / b - 100); return `<span class="${d >= 0 ? 'g' : 'r'}">${d >= 0 ? '▲' : '▼'} ${Math.abs(d)}%</span>`; };
const MT_FMT = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Denver', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
function holidayName(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!match) return '';
  const year = Number(match[1]);
  const utc = Date.UTC(year, Number(match[2]) - 1, Number(match[3]));
  const sunday = utc - new Date(utc).getUTCDay() * 86400000;
  const weekOf = (y, monthIndex, day) => {
    const anchor = Date.UTC(y, monthIndex, day);
    return anchor - new Date(anchor).getUTCDay() * 86400000;
  };
  if (sunday === weekOf(year, 11, 17) || sunday === weekOf(year - 1, 11, 17)) return 'Ullr Fest';
  if (sunday === weekOf(year, 11, 25) || sunday === weekOf(year - 1, 11, 25)) return 'Christmas';
  if (sunday === weekOf(year, 0, 1) || sunday === weekOf(year + 1, 0, 1)) return 'New Year';
  return '';
}
const UTC_DOW_FMT = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });
const mt = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? MT_FMT.format(new Date(t)) + ' MT' : String(iso || ''); };
const md = (s) => { const m = /^\d{4}-(\d\d)-(\d\d)/.exec(s || ''); return m ? `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[1] - 1]} ${+m[2]}` : ''; };
const numK = (n) => (n == null ? '—' : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(n));
let B = null;
let MK_MODE = 'nightly'; // 'nightly' | 'allin3'
let CAL_CYCLE = null; // selected Oct–Sep annual cycle start year (null -> auto default_cycle)
let CAL_OFFSET = null; // 0..9 within selected 12-month Oct–Sep cycle (null -> cycle default_offset)
let CAL_STAY = { checkin: null, checkout: null, adults: 2, children: 0, msg: '', initialized: false };
let CAL_QUOTE = { key: '', state: 'idle', quote: null, checkoutUrl: '', msg: '', seq: 0 };
const CAL_QUOTE_MEMO = new Map();
const CAL_QUOTE_FLIGHTS = new Map();
const CAL_QUOTE_MEMO_MS = 45000;
let CAL_HOVER_TIMER = 0;

function fmtUsdCents(cents) {
  const n = Math.round(Number(cents));
  if (!Number.isFinite(n)) return null;
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  return `${sign}$${String(dollars).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${rem < 10 ? '0' : ''}${rem}`;
}

// Calendar cells always show a dollar sign and a thousands comma ($1,034.80),
// including on tablet and mobile. Status words (Booked, Open) pass through.
function calCellPrice(text) {
  const raw = String(text ?? '').trim();
  const m = raw.match(/^(-)?\$?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?$/);
  if (!m) return raw;
  const grouped = m[2].replace(/,/g, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${m[1] || ''}$${grouped}${m[3] || ''}`;
}

function calQuoteAddsUp(view) {
  if (!view || !Array.isArray(view.rows) || !view.rows.length || !view.total) return false;
  let sum = 0;
  for (const row of view.rows) {
    if (!row || typeof row.cents !== 'number' || row.amount !== fmtUsdCents(row.cents)) return false;
    sum += row.cents;
  }
  if (view.total.amount !== fmtUsdCents(view.total.cents)) return false;
  return sum === view.total.cents;
}

function warmHospitableCheckout(url) {
  if (!document.head) return;
  if (!$('#bh-cal-pc')) {
    const dp = document.createElement('link'); dp.id = 'bh-cal-dp'; dp.rel = 'dns-prefetch'; dp.href = 'https://booking.hospitable.com';
    const pc = document.createElement('link'); pc.id = 'bh-cal-pc'; pc.rel = 'preconnect'; pc.href = 'https://booking.hospitable.com'; pc.crossOrigin = '';
    const fpc = document.createElement('link'); fpc.id = 'bh-cal-fpc'; fpc.rel = 'preconnect'; fpc.href = 'https://cdn.fonts.net'; fpc.crossOrigin = '';
    document.head.appendChild(dp); document.head.appendChild(pc); document.head.appendChild(fpc);
  }
  const prev = $('#bh-cal-pf');
  const prevSp = $('#bh-cal-spec');
  if (!url) {
    if (prev && prev.parentNode) prev.parentNode.removeChild(prev);
    if (prevSp && prevSp.parentNode) prevSp.parentNode.removeChild(prevSp);
    return;
  }
  const pf = prev || Object.assign(document.createElement('link'), { id: 'bh-cal-pf', rel: 'prefetch', as: 'document' });
  pf.href = url;
  if (!prev) document.head.appendChild(pf);
  try {
    if (typeof HTMLScriptElement === 'function' && HTMLScriptElement.supports && HTMLScriptElement.supports('speculationrules')) {
      if (prevSp && prevSp.parentNode) prevSp.parentNode.removeChild(prevSp);
      const sp = document.createElement('script');
      sp.id = 'bh-cal-spec';
      sp.type = 'speculationrules';
      sp.textContent = JSON.stringify({ prefetch: [{ source: 'list', urls: [url], eagerness: 'immediate' }] });
      document.head.appendChild(sp);
    }
  } catch {}
}

let CAL_DAY_MAP = new Map();
function rebuildCalDayMap() {
  const map = new Map();
  const hc = B && B.hospitable_calendar;
  if (hc && hc.cycles) {
    for (const cyc of Object.values(hc.cycles)) {
      for (const m of (cyc && cyc.months) || []) {
        for (const d of m.days || []) map.set(d.date, d);
      }
    }
  }
  CAL_DAY_MAP = map;
}
function calDayMap() { return CAL_DAY_MAP; }

function calStayKey() {
  return (CAL_STAY.checkin && CAL_STAY.checkout && CAL_STAY.checkout > CAL_STAY.checkin)
    ? `${CAL_STAY.checkin}|${CAL_STAY.checkout}|${CAL_STAY.adults}|${CAL_STAY.children}`
    : '';
}

function redrawCalendar() {
  const sec = $('#calendar');
  if (sec) sec.outerHTML = P.calendar();
}

function getCalMemo(key) {
  const m = CAL_QUOTE_MEMO.get(key);
  if (!m || !m.quote || Date.now() - m.at >= CAL_QUOTE_MEMO_MS || !calQuoteAddsUp(m.quote)) return null;
  return m;
}

function requestCalQuoteRaw(key) {
  if (CAL_QUOTE_FLIGHTS.has(key)) return CAL_QUOTE_FLIGHTS.get(key);
  const [checkin, checkout, adults, children] = key.split('|');
  const qUrl = `/api/quote?checkin=${encodeURIComponent(checkin)}&checkout=${encodeURIComponent(checkout)}&adults=${encodeURIComponent(adults)}&children=${encodeURIComponent(children)}`;
  const p = fetch(qUrl, { method: 'GET', cache: 'no-store', credentials: 'same-origin', headers: { accept: 'application/json' } })
    .then(async (r) => {
      if (r.status === 401) { location.href = '/login'; return { auth: true }; }
      const j = await r.json().catch(() => ({ ok: false }));
      const q = j && j.ok === true ? j.quote : null;
      if (q && q.checkin === checkin && q.checkout === checkout && String(q.adults) === adults && String(q.children) === children && calQuoteAddsUp(q)) {
        if (CAL_QUOTE_MEMO.size >= 8) CAL_QUOTE_MEMO.delete(CAL_QUOTE_MEMO.keys().next().value);
        const entry = { quote: q, checkoutUrl: j.checkout_url || '', at: Date.now() };
        CAL_QUOTE_MEMO.set(key, entry);
        return { ok: true, ...entry };
      }
      return { ok: false, msg: (j && j.error === 'dates_unavailable' && j.message) ? j.message : 'Could not confirm the live Hospitable checkout price right now.' };
    })
    .catch(() => ({ ok: false, msg: 'Could not reach Hospitable live quote right now.' }))
    .finally(() => { if (CAL_QUOTE_FLIGHTS.get(key) === p) CAL_QUOTE_FLIGHTS.delete(key); });
  CAL_QUOTE_FLIGHTS.set(key, p);
  return p;
}

function speculateCalCheckout(dateStr) {
  if (!CAL_STAY.checkin || CAL_STAY.checkout || !dateStr || dateStr <= CAL_STAY.checkin) return;
  const days = calDayMap();
  const startInfo = days.get(CAL_STAY.checkin);
  const endInfo = days.get(dateStr);
  if (!endInfo || endInfo.is_past || endInfo.closed_checkout) return;
  const sMs = Date.parse(`${CAL_STAY.checkin}T00:00:00Z`), eMs = Date.parse(`${dateStr}T00:00:00Z`);
  const nights = Math.round((eMs - sMs) / 864e5);
  if (nights < ((startInfo && startInfo.min_stay) || 2)) return;
  for (let k = 0; k < nights; k++) {
    const di = days.get(new Date(sMs + k * 864e5).toISOString().slice(0, 10));
    if (!di || di.state !== 'open') return;
  }
  const key = `${CAL_STAY.checkin}|${dateStr}|${CAL_STAY.adults}|${CAL_STAY.children}`;
  if (getCalMemo(key) || CAL_QUOTE_FLIGHTS.has(key)) return;
  requestCalQuoteRaw(key);
}

async function fetchCalQuote(force = false) {
  const key = calStayKey();
  if (!key) {
    CAL_QUOTE = { key: '', state: 'idle', quote: null, checkoutUrl: '', msg: '', seq: CAL_QUOTE.seq + 1 };
    warmHospitableCheckout('');
    redrawCalendar();
    return;
  }
  if (!force && CAL_QUOTE.key === key && (CAL_QUOTE.state === 'loading' || CAL_QUOTE.state === 'ready')) return;
  if (!force) {
    const memo = getCalMemo(key);
    if (memo) {
      CAL_QUOTE = { key, state: 'ready', quote: memo.quote, checkoutUrl: memo.checkoutUrl, msg: '', seq: CAL_QUOTE.seq + 1 };
      warmHospitableCheckout(memo.checkoutUrl);
      redrawCalendar();
      return;
    }
  }
  const seq = ++CAL_QUOTE.seq;
  CAL_QUOTE = { key, state: 'loading', quote: null, checkoutUrl: '', msg: '', seq };
  warmHospitableCheckout('');
  redrawCalendar();
  const out = await requestCalQuoteRaw(key);
  if (!out || out.auth || seq !== CAL_QUOTE.seq || key !== calStayKey()) return;
  if (out.ok) {
    CAL_QUOTE = { key, state: 'ready', quote: out.quote, checkoutUrl: out.checkoutUrl, msg: '', seq };
    warmHospitableCheckout(out.checkoutUrl);
  } else {
    CAL_QUOTE = { key, state: 'error', quote: null, checkoutUrl: '', msg: out.msg, seq };
  }
  redrawCalendar();
}

function pickCalDay(dateStr) {
  const days = calDayMap();
  const info = days.get(dateStr);
  if (!info || info.is_past) return;
  CAL_STAY.msg = '';
  const hasStart = CAL_STAY.checkin && !CAL_STAY.checkout;
  if (hasStart && dateStr > CAL_STAY.checkin) {
    const startInfo = days.get(CAL_STAY.checkin);
    const sMs = Date.parse(`${CAL_STAY.checkin}T00:00:00Z`), eMs = Date.parse(`${dateStr}T00:00:00Z`);
    const nights = Math.round((eMs - sMs) / 864e5);
    const minNeed = (startInfo && startInfo.min_stay) || 2;
    if (info.closed_checkout) {
      CAL_STAY.msg = `Check-out not offered on ${md(dateStr)}. Pick another departure date.`;
      redrawCalendar();
      return;
    }
    let allOpen = nights > 0;
    for (let k = 0; k < nights; k++) {
      const ds = new Date(sMs + k * 864e5).toISOString().slice(0, 10);
      const di = days.get(ds);
      if (!di || di.state !== 'open') { allOpen = false; break; }
    }
    if (!allOpen) {
      if (info.state === 'open' && !info.closed_checkin) {
        CAL_STAY.checkin = dateStr; CAL_STAY.checkout = null;
        CAL_STAY.msg = 'Stay range crossed a booked or blocked night — started new check-in instead.';
      } else {
        CAL_STAY.msg = 'Cannot select across booked or blocked nights.';
      }
      fetchCalQuote(true);
      return;
    }
    if (nights < minNeed) {
      CAL_STAY.msg = `${md(CAL_STAY.checkin)} requires a ${minNeed}-night minimum stay (${nights}n selected).`;
      redrawCalendar();
      return;
    }
    CAL_STAY.checkout = dateStr;
    fetchCalQuote(false);
    return;
  }
  if (info.state !== 'open') return;
  if (info.closed_checkin) {
    CAL_STAY.msg = `Check-in not offered on ${md(dateStr)}.`;
    redrawCalendar();
    return;
  }
  CAL_STAY.checkin = dateStr;
  CAL_STAY.checkout = null;
  CAL_QUOTE = { key: '', state: 'idle', quote: null, checkoutUrl: '', msg: '', seq: CAL_QUOTE.seq + 1 };
  warmHospitableCheckout('');
  redrawCalendar();
}

async function api(path, opts) {
  const r = await fetch(path, { credentials: 'same-origin', ...opts, headers: { 'content-type': 'application/json', ...(opts && opts.headers) } });
  if (r.status === 401) { location.href = '/login'; throw new Error('login'); }
  const j = await r.json(); if (!r.ok) throw new Error(j.error || 'error'); return j;
}
const widths = (root = document) => root.querySelectorAll('[data-w]').forEach((el) => { el.style.width = Math.max(0, Math.min(100, +el.dataset.w)) + '%'; });
const navHtml = () => '<button id="refreshBtn" class="navbtn" type="button">Refresh page</button>';

// tiny inline SVG trend line (attributes only; CSP forbids inline style)
function spark(vals, label) {
  const v = (vals || []).filter((x) => Number.isFinite(x)); if (v.length < 2) return '';
  const W = 80, H = 26, lo = Math.min(...v), hi = Math.max(...v), rng = hi - lo || 1;
  const pts = v.map((y, i) => `${(i * W / (v.length - 1)).toFixed(1)},${(H - 3 - (y - lo) * (H - 6) / rng).toFixed(1)}`);
  const last = pts[pts.length - 1].split(',');
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}"><polyline points="${pts.join(' ')}"/><circle cx="${last[0]}" cy="${last[1]}" r="2.4"/></svg>`;
}

// 3-Year Monthly Booking Pace SVG chart (2024 vs 2025 vs 2026)
function pace3YrChart(p3) {
  if (!p3 || !p3.months || !p3.months.length) return '';
  const [y0, y1, y2] = p3.years;
  const rows = p3.months;
  const W = 540, H = 132, padL = 26, padR = 10, padT = 10, padB = 22;
  const x = (i) => padL + i * (W - padL - padR) / Math.max(1, rows.length - 1);
  const y = (v) => padT + (H - padT - padB) - (Math.max(0, Math.min(100, v)) / 100) * (H - padT - padB);
  const grid = [0, 50, 100].map((v) => `<line class="gl" x1="${padL}" y1="${y(v).toFixed(1)}" x2="${W - padR}" y2="${y(v).toFixed(1)}"/><text class="yl" x="${padL - 4}" y="${(y(v) + 3).toFixed(1)}" text-anchor="end">${v}%</text>`).join('');
  const line = (yr, cls) => {
    const pts = [];
    rows.forEach((r, i) => { const v = r.occ[yr]; if (Number.isFinite(v)) pts.push(`${x(i).toFixed(1)},${y(v).toFixed(1)}`); });
    return pts.length >= 2 ? `<polyline class="${cls}" points="${pts.join(' ')}"/>` : '';
  };
  const labels = rows.map((r, i) => `<text class="xl" x="${x(i).toFixed(1)}" y="${H - 4}" text-anchor="middle">${esc(r.label)}</text>`).join('');
  return `<div class="plchart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="3-year monthly occupancy pace ${y0}, ${y1}, ${y2}">${grid}${line(y0, 'med')}${line(y1, 'p75')}${line(y2, 'me')}${labels}</svg>
    <div class="pllegs"><span class="plleg me">${y2} (this yr)</span><span class="plleg p75">${y1} (last yr)</span><span class="plleg med">${y0} (2 yrs ago)</span></div></div>`;
}

// Compact chart of Breckhaus list vs one bedroom set's median / top quarter / top 10%.
function plChart(nights, set, title) {
  const rows = (nights || []).filter((n) => n && n.date);
  if (rows.length < 2) return '';
  const series = [
    { k: 'me', label: 'Breckhaus list', get: (n) => n.breckhaus_list },
    { k: 'med', label: `${set} median`, get: (n) => n.market && n.market[set] && n.market[set].median },
    { k: 'p75', label: `${set} top quarter`, get: (n) => n.market && n.market[set] && n.market[set].p75 },
    { k: 'p90', label: `${set} top 10%`, get: (n) => n.market && n.market[set] && n.market[set].p90 },
  ];
  const vals = [];
  for (const n of rows) for (const s of series) { const v = s.get(n); if (Number.isFinite(v)) vals.push(v); }
  if (vals.length < 2) return '';
  const W = 640, H = 120, padL = 6, padR = 6, padT = 8, padB = 22;
  const lo = Math.min(...vals), hi = Math.max(...vals), rng = hi - lo || 1;
  const x = (i) => padL + i * (W - padL - padR) / Math.max(1, rows.length - 1);
  const y = (v) => padT + (H - padT - padB) - (v - lo) * (H - padT - padB) / rng;
  const line = (s) => {
    const pts = [];
    rows.forEach((n, i) => { const v = s.get(n); if (Number.isFinite(v)) pts.push(`${x(i).toFixed(1)},${y(v).toFixed(1)}`); });
    return pts.length >= 2 ? `<polyline class="${s.k}" points="${pts.join(' ')}"/>` : '';
  };
  const ticks = [0, Math.floor((rows.length - 1) / 2), rows.length - 1].filter((v, i, a) => a.indexOf(v) === i);
  const labels = ticks.map((i) => {
    const anchor = i === 0 ? 'start' : i === rows.length - 1 ? 'end' : 'middle';
    return `<text class="xl" x="${x(i).toFixed(1)}" y="${H - 4}" text-anchor="${anchor}">${esc(md(rows[i].date))}</text>`;
  }).join('');
  const legend = series.map((s) => `<span class="plleg ${s.k}">${esc(s.label)}</span>`).join('');
  return `<div class="plchart"><h3>${esc(title)}</h3><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">${series.map(line).join('')}${labels}</svg><div class="pllegs">${legend}</div></div>`;
}

const MONTH_FULL = { Jan: 'January', Feb: 'February', Mar: 'March', Apr: 'April', May: 'May', Jun: 'June', Jul: 'July', Aug: 'August', Sep: 'September', Oct: 'October', Nov: 'November', Dec: 'December' };
function plainAlert(f) {
  if (!f || /^pace-ly-\d+$/.test(f.id || '')) return '';
  const pace = [...String(f.title || '').matchAll(/(\d+)d\s+(\d+)%\s+vs\s+(\d+)%/g)];
  if (f.kind === 'pace' && pace.length) {
    const bits = pace.map((m, i) => (i === 0
      ? `next ${m[1]} nights ${m[2]} percent booked versus ${m[3]} percent market`
      : `next ${m[1]} nights ${m[2]} versus ${m[3]}`));
    const lastYear = [...String(f.why || '').matchAll(/(\d+)d\s+(\d+)%/g)].map((m) => m[2]);
    const compared = lastYear.length ? `, compared to last year ${lastYear.join(', ').replace(/, ([^,]+)$/, ', and $1')} percent` : '';
    return `Pace trailing the market — ${bits.join(', ')}${compared}.`;
  }
  const drop = /([A-Z][a-z]{2}) (\d+): \$(\d[\d,]*)\s*(?:→|->)\s*\$(\d[\d,]*)\s*\([−-](\d+)%\)/.exec(f.title || '');
  if (f.kind === 'rate_drop' && drop) {
    const from = Number(drop[3].replace(/,/g, '')).toLocaleString('en-US');
    const to = Number(drop[4].replace(/,/g, '')).toLocaleString('en-US');
    return `${MONTH_FULL[drop[1]] || drop[1]} ${drop[2]} rate dropped from ${from} to ${to} dollars, down ${drop[5]} percent from yesterday's snapshot.`;
  }
  return [stripNeedsYes(f.title), stripNeedsYes(f.why)].filter(Boolean).join('. ');
}
const flagRow = (f) => `<li class="fli ${esc(f.sev)}"><span class="fdot"></span><div class="ft"><b>${esc(plainAlert(f))}</b></div></li>`;
function dollars(raw) {
  const n = Number(String(raw).replace(/,/g, ''));
  return Number.isFinite(n) ? n.toLocaleString('en-US') : String(raw);
}
function digestAlerts(flags) {
  const pace = [];
  const drops = [];
  const other = [];
  for (const f of flags || []) {
    if (!f || /^pace-ly-\d+$/.test(f.id || '')) continue;
    const windows = [...String(f.title || '').matchAll(/(\d+)d\s+(\d+)%\s+vs\s+(\d+)%/g)];
    if (f.kind === 'pace' && windows.length) {
      const lastYear = new Map([...String(f.why || '').matchAll(/(\d+)d\s+(\d+)%/g)].map((m) => [m[1], m[2]]));
      const cards = windows.map((m) => {
        const booked = Number(m[2]);
        const market = Number(m[3]);
        const ly = lastYear.get(m[1]);
        const behind = Number.isFinite(booked) && Number.isFinite(market) && booked < market;
        return `<div class="pacewin"><span class="pacewhen">Next ${m[1]} nights</span><div class="pacenums"><div><span>Booked</span><b class="${behind ? 'behind' : ''}">${m[2]}%</b></div><div><span>Market</span><b>${m[3]}%</b></div><div><span>Last year</span><b>${ly ? `${ly}%` : '—'}</b></div></div></div>`;
      }).join('');
      pace.push(`<div class="digest"><div class="digesthd">Pace is behind the market</div><div class="pacewindows">${cards}</div></div>`);
      continue;
    }
    const drop = /^([A-Z][a-z]{2}) (\d+)(?:–(\d+))?(?: \((\d+) nts\))?: \$(\d[\d,]*)\s*(?:→|->)\s*\$(\d[\d,]*)(?:\s*\([−-](\d+)%\))?/.exec(f.title || '');
    if (f.kind === 'rate_drop' && drop) {
      const when = drop[3]
        ? `${MONTH_FULL[drop[1]] || drop[1]} ${drop[2]}–${drop[3]}${drop[4] ? `, ${drop[4]} nights` : ''}`
        : `${MONTH_FULL[drop[1]] || drop[1]} ${drop[2]}`;
      drops.push({ sev: f.sev, when, from: dollars(drop[5]), to: dollars(drop[6]), pct: drop[7] });
      continue;
    }
    const text = plainAlert(f);
    if (text) other.push({ sev: f.sev, text });
  }
  const dropHtml = drops.length
    ? `<div class="digest"><div class="digesthd">Rates fell since yesterday</div><div class="dropgrid"><div class="drophead"><span>Night</span><span>Was</span><span>Now</span><span>Change</span></div>${drops.map((d) => `<div class="droprow"><span>${esc(d.when)}</span><span class="dropfrom">$${esc(d.from)}</span><b>$${esc(d.to)}</b>${d.pct ? `<b class="droppct">−${esc(d.pct)}%</b>` : '<span></span>'}</div>`).join('')}</div></div>`
    : '';
  const otherHtml = other.length
    ? `<div class="digest"><div class="digesthd">Other notes</div><ul class="flist">${other.map((a) => `<li class="fli ${esc(a.sev)}"><span class="fdot"></span><div class="ft"><b>${esc(a.text)}</b></div></li>`).join('')}</ul></div>`
    : '';
  return { paceHtml: pace.join(''), dropHtml, otherHtml, count: pace.length + drops.length + other.length };
}

function plFeedCard() {
  const f = B.market_percentiles, nights = f && f.nights;
  if (!f || !nights || !nights.length) return '';
  const money = (n) => (n == null ? '—' : usd(n));
  const cell = (n, set, k) => money(n.market && n.market[set] ? n.market[set][k] : null);
  const sample = (() => {
    const bits = [];
    for (const set of ['3BR', '4BR']) {
      const ns = nights.map((n) => n.market && n.market[set] && n.market[set].n).filter((v) => v != null);
      if (!ns.length) continue;
      const lo = Math.min(...ns), hi = Math.max(...ns);
      bits.push(lo === hi ? `${set}: ${lo} listings` : `${set}: ${lo}–${hi} listings`);
    }
    return bits.length ? `Sample size: ${bits.join(' · ')}.` : '';
  })();
  const row = (n) => `<tr><td>${esc(md(n.date))}</td><td>${money(n.breckhaus_list)}</td><td>${cell(n, '3BR', 'median')}</td><td>${cell(n, '3BR', 'p75')}</td><td>${cell(n, '3BR', 'p90')}</td><td>${cell(n, '4BR', 'median')}</td><td>${cell(n, '4BR', 'p75')}</td><td>${cell(n, '4BR', 'p90')}</td></tr>`;
  const plLead = (() => {
    const comp = nights.filter((n) => n.breckhaus_list != null && n.market && n.market['3BR'] && n.market['3BR'].p75 != null);
    if (!comp.length) return '';
    const aboveP75 = comp.filter((n) => n.breckhaus_list >= n.market['3BR'].p75).length;
    const share = Math.round((100 * aboveP75) / comp.length);
    return share >= 60
      ? 'Your asking prices sit near the top of the local 3-bedroom range on most open nights — hold firm on busy ski weekends, and move quiet midweek nights closer to the middle of the pack.'
      : 'Your asking prices track close to the middle of nearby 3-bedroom homes — push rates higher on peak weekends where your sauna and cabin stand out.';
  })();
  return `<div class="card" id="plfeed"><h3>Open-night list vs nearby 3BR / 4BR <span class="lab">${esc(f.source || 'PriceLabs')} · as of ${esc(mt(f.as_of))} · ${nights.length} nights</span></h3>
    ${plLead ? `<div class="leadline">${esc(plLead)}</div>` : ''}
    ${sample ? `<div class="sumline">${esc(sample)} <b>Median</b> = middle (50th pct) listing · <b>Top 25% (P75)</b> = pricier than 75% of nearby listings · <b>Top 10% (P90)</b> = luxury top decile.</div>` : ''}
    <div class="plgrid">
      <div class="plcharts">${plChart(nights, '3BR', 'Breckhaus vs 3BR')} ${plChart(nights, '4BR', 'Breckhaus vs 4BR')}</div>
      <div class="tw pltw"><table class="mk pln"><thead><tr><th>Night</th><th>Breckhaus</th><th>3BR Median</th><th>3BR Top 25%</th><th>3BR Top 10%</th><th>4BR Median</th><th>4BR Top 25%</th><th>4BR Top 10%</th></tr></thead>
      <tbody>${nights.map(row).join('')}</tbody></table></div>
    </div>
    <div class="note">Display only. Nightly list prices before fees. No pricing change is automated here.</div></div>`;
}

function corridorCard(title, subtitle, cor, cotripLive) {
  if (!cor) return `<div class="card"><h3>${esc(title)}</h3><div class="lab">Traffic data loading…</div></div>`;
  const incCount = (cor.incidents || []).length;
  const chCount = (cor.chain_laws || []).length;
  const statusTag = chCount > 0 ? '<span class="tag t-WARN">CHAIN / TRACTION LAW</span>'
    : incCount > 0 ? `<span class="tag t-WARN">${incCount} ACTIVE INCIDENT${incCount === 1 ? '' : 'S'}</span>`
    : cotripLive ? '<span class="tag t-OK">CLEAR · LIVE</span>'
    : '<span class="tag t-SNAPSHOT">OTIS BASELINE</span>';
  const incHtml = (cor.incidents || []).length
    ? `<ul class="trlist">${cor.incidents.slice(0, 5).map((x) => `<li><b>${esc(x.route)}${x.direction ? ` ${esc(x.direction)}` : ''} · ${esc(x.type)}</b><div class="lab">${esc(x.desc)}${x.delay ? ` · Delay: ${esc(x.delay)}` : ''}</div></li>`).join('')}</ul>`
    : `<div class="okline">${cotripLive ? 'No active closures or major incidents reported on COtrip right now.' : 'Waiting on live COtrip feed.'}</div>`;
  const chainHtml = chCount
    ? `<div class="chbox"><b>Chain / Traction Laws:</b> ${cor.chain_laws.map((c) => esc(c.desc || c.condition)).join(' · ')}</div>`
    : '';
  const condHtml = (cor.conditions || []).length
    ? `<div class="conds">${cor.conditions.slice(0, 4).map((c) => `<span class="chip">${esc(c.route)}: ${esc(c.condition)}</span>`).join('')}</div>`
    : '';
  const otisTop = (cor.otis || []).slice(0, 3);
  const otisHtml = otisTop.length
    ? `<div class="otis"><b>CDOT OTIS Corridor Volume (AADT):</b> ${otisTop.map((o) => `${esc(o.loc.replace(/^ON (I-70|SH 285)\s+/i, '').slice(0, 34))} (${numK(o.aadt)}/day)`).join(' · ')}</div>`
    : '';
  return `<div class="card trafcard">
    <h3>${esc(title)} ${statusTag}</h3>
    <div class="lab trafsub">${esc(subtitle)}</div>
    ${chainHtml}
    ${condHtml}
    ${incHtml}
    ${otisHtml}
  </div>`;
}

function demandCard() {
  const dem = B.demand || {};
  const tr = dem.trends, wk = dem.wiki, tn = dem.tunnel, ski = dem.ski;
  const skiHtml = ski ? (() => {
    const r = ski.resort, sn = ski.snotel;
    const pills = [];
    if (r && r.base_in != null) pills.push(`<div class="skipill"><span>Base depth</span><b>${r.base_in}″</b><em>${r.snow24_in != null ? `24h: ${r.snow24_in}″` : ''}${r.snow72_in != null ? ` · 72h: ${r.snow72_in}″` : ''}</em></div>`);
    else if (sn && sn.snow_depth_in != null) pills.push(`<div class="skipill"><span>SNOTEL depth</span><b>${sn.snow_depth_in}″</b><em>Hoosier Pass</em></div>`);
    if (r && r.lifts_open != null) pills.push(`<div class="skipill"><span>Lifts open</span><b>${r.lifts_open}/${r.lifts_total}</b><em>${r.lifts_pct ?? '—'}% running</em></div>`);
    if (r && r.runs_open != null) pills.push(`<div class="skipill${r.runs_pct != null && r.runs_pct < 25 ? ' warn' : ''}"><span>Terrain open</span><b>${r.runs_pct ?? '—'}%</b><em>${r.runs_open}/${r.runs_total} runs</em></div>`);
    if (sn && sn.pct_normal != null) pills.push(`<div class="skipill${sn.pct_normal < 85 ? ' warn' : ''}"><span>Snowpack</span><b>${sn.pct_normal}%</b><em>${sn.swe_in}″ vs ${sn.swe_median_in}″ med</em></div>`);
    return pills.length ? `<div class="demblock"><div class="demhd"><b>Breckenridge Ski Conditions</b> ${L('REAL')}</div><div class="skigrid">${pills.join('')}</div></div>` : '';
  })() : '';

  const trendsHtml = tr && tr.summary && tr.summary.length
    ? `<div class="demblock"><div class="demhd"><b>Google Trends (US, 90d)</b> ${L('REAL')} <span class="lab">${esc(mt(tr.as_of))}</span></div>
      ${tr.summary.map((s) => `<div class="demrow"><span class="demk">${esc(s.term)}</span>${spark(s.spark, s.term)}<b>${s.latest ?? '—'}</b><span class="${s.delta_pct != null && s.delta_pct >= 0 ? 'g' : 'r'}">${s.delta_pct != null ? `${sgn(s.delta_pct)}${Math.abs(s.delta_pct)}% vs 30d` : ''}</span></div>`).join('')}</div>`
    : `<div class="demblock"><div class="demhd"><b>Google Trends</b> <span class="lab">Pending first SerpAPI pull</span></div></div>`;

  const wikiHtml = wk
    ? `<div class="demblock"><div class="demhd"><b>Wikipedia · Breckenridge Ski Resort</b> ${L('REAL')}</div>
      <div class="demrow"><span class="demk">7-day avg views/day</span>${spark(wk.spark, 'Breckenridge Ski Resort Wikipedia daily views')}<b>${wk.avg7 ?? '—'}/d</b><span class="${wk.delta_pct != null && wk.delta_pct >= 0 ? 'g' : 'r'}">${wk.delta_pct != null ? `${sgn(wk.delta_pct)}${Math.abs(wk.delta_pct)}% vs prior 21d` : ''}</span></div></div>`
    : '';

  const tunnelHtml = tn && tn.latest_total
    ? `<div class="demblock"><div class="demhd"><b>Eisenhower Tunnel Traffic (CDOT)</b> ${L('REAL')}</div>
      <div class="demrow"><span class="demk">Latest (${esc(tn.latest_month)} 2026)</span><b>${numK(tn.latest_total)}</b><span class="lab">${numK(tn.latest_daily)}/day</span><span class="${tn.yoy_month_pct != null && tn.yoy_month_pct >= 0 ? 'g' : 'r'}">${tn.yoy_month_pct != null ? `${sgn(tn.yoy_month_pct)}${Math.abs(tn.yoy_month_pct)}% YoY` : ''}</span></div>
      <div class="demrow"><span class="demk">YTD Thru ${esc(tn.latest_month)}</span><b>2026: ${numK(tn.ytd_2026)}</b><span class="lab">2025: ${numK(tn.ytd_2025)} · 2024: ${numK(tn.ytd_2024)}</span><span class="${tn.ytd_yoy_pct != null && tn.ytd_yoy_pct >= 0 ? 'g' : 'r'}">${tn.ytd_yoy_pct != null ? `${sgn(tn.ytd_yoy_pct)}${Math.abs(tn.ytd_yoy_pct)}% YoY` : ''}</span></div></div>`
    : '';

  return `<div class="card"><h3>Ski &amp; Demand Leading Indicators ${L('REAL')}</h3>${skiHtml}${trendsHtml}${wikiHtml}${tunnelHtml}
    <div class="note">OnTheSnow Breckenridge + USDA SNOTEL Hoosier Pass + SerpAPI Google Trends + Wikimedia + CDOT Eisenhower Tunnel.</div></div>`;
}

const P = {
  header() {
    const s = B.sources, ds = s.daily_sync;
    const feeds = [
      ['Hospitable', s.hospitable.label === 'REAL'],
      ['PriceLabs', !!s.pricelabs],
      ['Apify', !!(s.apify && s.apify.calendars)],
      ['CDOT', !!(s.traffic && s.traffic.cotrip_live)],
      ['Trends', !!s.serpapi],
      ['Weather', s.weather.label === 'REAL'],
    ];
    const liveCount = feeds.filter(([, ok]) => ok).length;
    const delayed = feeds.filter(([, ok]) => !ok).map(([name]) => name);
    const feedPill = delayed.length === 0
      ? `<span class="sdot ok">${liveCount}/${feeds.length} feeds live</span>`
      : `<span class="sdot warn">${liveCount}/${feeds.length} live · delayed: ${esc(delayed.join(', '))}</span>`;
    $('#tname').textContent = String(B.tenant.name || 'Breckhaus A-Frame').replace(/\s*[·,–—-]\s*Breckenridge\b/i, '').trim();
    $('#asof').innerHTML = `${feedPill}
      <span class="gold">Page last updated ${esc(mt(new Date().toISOString()))}</span>
      ${ds ? `<span>Sync <b class="${ds.stale ? 'r' : 'g'}">${esc(ds.date)}</b></span>` : ''}`;
  },

  // Pinned decision and today's numbers. Year history opens in place.
  top() {
    const S = B.stats;
    const split = B.revops && B.revops.wknd_mid && B.revops.wknd_mid.next60;
    const w = split && split.wknd, m = split && split.mid;
    const gaps = B.gaps || {};
    const open = B.flags || [];
    const decision = B.decision || (B.suggestion ? stripNeedsYes(B.suggestion.text) : 'No pricing recommendation yet.');
    const cell = (label, value) => `<div class="dcell"><span>${label}</span><b>${value}</b></div>`;
    const col = (title, k, vs) => `<div class="card kcard"><h3>${title}</h3><div class="kpi">${usd(S[k].revenue)}${vs ? `<small>${dlt(S[k].revenue, S[vs].revenue)}</small>` : ''}</div>
      <div class="kmeta"><span>Occupancy <b>${pct(S[k].occupancy)}</b></span><span>Average nightly rate <b>${usd(S[k].adr)}</b></span><span>Revenue per available night <b>${usd(S[k].revpar)}</b></span><span>Nights <b>${S[k].nights}</b></span></div></div>`;
    const year = S
      ? `<div class="yhrow"><section class="openblock" id="year-to-date"><h2>Year to date</h2><div class="grid">${col('This year to date', 'ytd', 'ly_ytd')}</div></section><section class="openblock" id="history"><h2>History</h2><div class="grid histgrid">${col('Same dates last year', 'ly_ytd')}${S.best_year ? col(`Best year, ${S.best_year.year}${S.best_year.partial ? ', year to date' : ''}`, 'best_year') : ''}${col(`All time, since ${esc(String(B.tenant.listing_start || '').slice(0, 4))}`, 'all_time')}</div></section></div>`
      : `<div class="yhrow"><section class="openblock" id="year-to-date"><h2>Year to date</h2><p>Year to date numbers are not available yet.</p></section><section class="openblock" id="history"><h2>History</h2><p>History is not available yet.</p></section></div>`;
    const moves = (B.moves || []).slice(0, 3).map((mv) => {
      const title = stripNeedsYes(mv.title);
      if (!title) return null;
      const cut = title.indexOf(':');
      if (cut > 0 && cut < 72) return { head: title.slice(0, cut).trim(), body: title.slice(cut + 1).trim() };
      return { head: title, body: '' };
    }).filter(Boolean);
    const alertHtml = digestAlerts(open);
    const watch = computeAlertStrip(B).map((a) => {
      const cut = String(a.text || '').indexOf(':');
      const label = cut > 0 ? a.text.slice(0, cut).trim() : 'Note';
      const detail = cut > 0 ? a.text.slice(cut + 1).trim() : a.text;
      return { sev: a.sev, label, detail };
    });
    const watchHtml = watch.length
      ? `<div class="digest"><div class="digesthd">Also on the radar</div>${watch.map((a) => `<div class="watchrow"><b>${esc(a.label)}</b><span>${esc(a.detail)}</span></div>`).join('')}</div>`
      : '';
    const pairBits = [alertHtml.dropHtml, watchHtml, alertHtml.otherHtml].filter(Boolean);
    const pair = pairBits.length ? `<div class="todaypair">${pairBits.join('')}</div>` : '';
    const moveCards = moves.length
      ? `<div class="digest" id="moves-today"><div class="digesthd">Moves to make today</div><ol class="moves">${moves.map((mv) => `<li><b>${esc(mv.head)}</b>${mv.body ? `<div class="why">${esc(mv.body)}</div>` : ''}</li>`).join('')}</ol></div>`
      : `<div class="digest" id="moves-today"><div class="digesthd">Moves to make today</div><p>Nothing that needs a move today.</p></div>`;
    const hasAlerts = alertHtml.paceHtml || pair;
    const alertBlock = `<section class="openblock" id="alerts-today"><h2>Today</h2><div class="todaystack">${alertHtml.paceHtml}${pair}${moveCards}</div>${hasAlerts || moves.length ? '' : '<p>No alerts today.</p>'}</section>`;
    return {
      pin: `<section id="top" class="cockpit-in">
      <p class="decision"><span class="reclabel">Recommendation</span><span class="rectext">${esc(decision)}</span></p>
      <div class="dstrip" aria-label="Numbers that need a look today">
        ${cell('Open nights, next 30 days', gaps.open30 != null ? String(gaps.open30) : '—')}
        ${cell('Weekend occupancy, next 60 days', w ? pct(w.occ) : '—')}
        ${cell('Weekday occupancy, next 60 days', m ? pct(m.occ) : '—')}
        ${cell('Weekend list price', w && w.list_avg != null ? usd(w.list_avg) : '—')}
        ${cell('Weekday list price', m && m.list_avg != null ? usd(m.list_avg) : '—')}
        ${cell('Alerts today', String(alertHtml.count + watch.length))}
      </div>
      ${year}
    </section>`,
      open: alertBlock,
    };
  },

  // Hospitable Annual Cycle (Oct 1 – Sep 30) Calendar — auto-rolls Oct 1, 3 months displayed in a row with carousel + inline cycle selector
  calendar() {
    const hc = B.hospitable_calendar;
    if (!hc || !hc.cycles) return '';
    const cycleYears = hc.cycle_years || Object.keys(hc.cycles);
    if (!CAL_CYCLE || !hc.cycles[CAL_CYCLE]) CAL_CYCLE = hc.default_cycle || cycleYears[cycleYears.length - 1];
    const cyc = hc.cycles[CAL_CYCLE];
    if (!cyc || !Array.isArray(cyc.months) || !cyc.months.length) return '';
    const months = cyc.months;
    const vis = 3;
    const maxOff = Math.max(0, months.length - vis);
    if (CAL_OFFSET == null) CAL_OFFSET = cyc.default_offset ?? 0;
    if (CAL_OFFSET < 0) CAL_OFFSET = 0;
    if (CAL_OFFSET > maxOff) CAL_OFFSET = maxOff;
    const shown = months.slice(CAL_OFFSET, CAL_OFFSET + vis);
    const sum = cyc.summary || {};
    const winLabel = shown.length
      ? `${shown[0].short_label} – ${shown[shown.length - 1].short_label} (${CAL_OFFSET + 1}–${CAL_OFFSET + shown.length}/12)`
      : '';
    const platName = (p) => {
      const k = String(p || '').toLowerCase();
      if (k === 'airbnb') return 'Airbnb';
      if (k === 'vrbo' || k === 'homeaway') return 'Vrbo';
      if (k === 'direct' || k === 'manual') return 'Direct';
      if (k === 'hospitable') return 'Hospitable';
      return k ? k[0].toUpperCase() + k.slice(1) : 'Booked';
    };
    const platCls = (p) => {
      const k = String(p || '').toLowerCase();
      if (k === 'airbnb') return 'p-abnb';
      if (k === 'vrbo' || k === 'homeaway') return 'p-vrbo';
      if (k === 'direct' || k === 'manual') return 'p-dir';
      return 'p-other';
    };
    const syncText = hc.has_guest_prices
      ? `Hospitable Guest Booking Calendar + Live Checkout Quote API${hc.as_of ? ` · synced ${mt(hc.as_of)}` : ''}`
      : hc.has_hospitable_calendar
        ? `Hospitable Calendar + Reservations API${hc.as_of ? ` · synced ${mt(hc.as_of)}` : ''}`
        : `Hospitable Reservations${B.sources && B.sources.hospitable && B.sources.hospitable.synced ? ` · synced ${mt(B.sources.hospitable.synced)}` : ''}`;

    const leadLine = `${cyc.label} annual cycle (auto-rolls every Oct 1): ${sum.booked_nights ?? 0} nights booked (${sum.occupancy_pct ?? 0}% Occupancy · ${usd(sum.booked_rev)} across ${sum.stays_count ?? 0} paid stays) and ${sum.open_nights ?? 0} open nights — open nights display Hospitable’s live guest checkout rate to the cent; click any open check-in & check-out dates for Hospitable’s exact checkout breakdown.`;

    const quotedNightMap = new Map();
    if (CAL_QUOTE.state === 'ready' && CAL_QUOTE.quote && CAL_QUOTE.key === calStayKey() && Array.isArray(CAL_QUOTE.quote.nightly)) {
      for (const n of CAL_QUOTE.quote.nightly) quotedNightMap.set(n.date, n.amount);
    }

    const renderMonth = (m) => {
      const blanks = Array.from({ length: m.first_dow }, () => ({ html: '<div class="calday empty" aria-hidden="true"></div>', holiday: '' }));
      const cells = (m.days || []).map((d) => {
        const cls = ['calday', `st-${d.state}`];
        if (d.state === 'booked' && d.platform) cls.push(platCls(d.platform));
        if (d.is_past) cls.push('past');
        const holiday = holidayName(d.date);
        if (holiday) cls.push('hol');
        if (d.is_today) cls.push('today');
        if (d.is_checkin) cls.push('ci');
        if (d.is_last_night) cls.push('ln');
        if (d.has_checkout) cls.push('co');
        const isSelStart = CAL_STAY.checkin === d.date;
        const isSelEnd = CAL_STAY.checkout === d.date;
        const isSelIn = CAL_STAY.checkin && CAL_STAY.checkout && d.date > CAL_STAY.checkin && d.date < CAL_STAY.checkout;
        if (isSelStart) cls.push('sel-s');
        if (isSelEnd) cls.push('sel-e');
        if (isSelIn) cls.push('sel-in');
        const canPickCheckout = Boolean(CAL_STAY.checkin && !CAL_STAY.checkout && d.date > CAL_STAY.checkin && !d.is_past && !d.closed_checkout);
        const pickable = (!d.is_past && d.state === 'open') || canPickCheckout;
        if (pickable) cls.push('pickable');
        const quotedAmt = quotedNightMap.get(d.date);
        const guestRate = quotedAmt || d.price_formatted || null;
        const rateTxt = d.state === 'booked'
          ? (d.nightly_rate ? calCellPrice(d.nightly_rate) : 'Booked')
          : d.state === 'owner'
            ? 'Owner'
            : d.state === 'window'
              ? 'Window'
              : d.state === 'blocked'
                ? 'Blocked'
                : (guestRate ? calCellPrice(guestRate) : (d.is_past ? '—' : 'Open'));
        const evDot = d.event && d.event_tier !== 'mud' ? '<span class="calev" aria-hidden="true"></span>' : '';
        const tipParts = [
          d.date,
          d.stay_label || (d.state === 'open' ? `Open${guestRate ? ` · ${guestRate}/nt (Hospitable guest checkout rate)` : ''}${d.min_stay ? ` · ${d.min_stay}n min` : ''}` : d.state),
          d.event ? `Event: ${d.event}` : '',
          holiday,
        ].filter(Boolean).join(' · ');
        const attr = pickable ? ` data-calday="${esc(d.date)}" role="button" tabindex="0"` : '';
        return { html: `<div class="${cls.join(' ')}"${attr} title="${esc(tipParts)}"><span class="calnum">${d.day_num}${evDot}</span><span class="calrt">${esc(rateTxt)}</span></div>`, holiday };
      });
      const slots = blanks.concat(cells);
      while (slots.length % 7) slots.push({ html: '<div class="calday empty" aria-hidden="true"></div>', holiday: '' });
      const weeks = [];
      for (let i = 0; i < slots.length; i += 7) {
        const week = slots.slice(i, i + 7);
        const name = week.map((slot) => slot.holiday).find(Boolean) || '';
        weeks.push(`<div class="calweek${name ? ' holweek' : ''}"${name ? ` title="${esc(name)}"` : ''}>${week.map((slot) => slot.html).join('')}</div>`);
      }
      const ms = m.summary || {};
      const blkCnt = (ms.blocked_nights || 0) + (ms.owner_nights || 0);
      return `<div class="calmo">
        <div class="calmohd">
          <b>${esc(m.label)}</b>
          <span class="calmostats"><b class="${ms.occupancy_pct >= 50 ? 'g' : ms.occupancy_pct >= 25 ? 'ac' : ''}">${ms.occupancy_pct}% booked</b> · ${ms.booked_nights} booked · ${ms.open_nights} open${blkCnt > 0 ? ` · ${blkCnt} blocked` : ''}</span>
        </div>
        <div class="caldow"><span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span></div>
        <div class="caldays">${weeks.join('')}</div>
      </div>`;
    };

    const qView = (CAL_QUOTE.state === 'ready' && CAL_QUOTE.quote && CAL_QUOTE.key === calStayKey() && calQuoteAddsUp(CAL_QUOTE.quote))
      ? CAL_QUOTE.quote
      : null;
    const stayLabel = CAL_STAY.checkin && CAL_STAY.checkout
      ? `${md(CAL_STAY.checkin)} – ${md(CAL_STAY.checkout)} (${Math.round((Date.parse(`${CAL_STAY.checkout}T00:00:00Z`) - Date.parse(`${CAL_STAY.checkin}T00:00:00Z`)) / 864e5)} nights)`
      : CAL_STAY.checkin
        ? `Check-in ${md(CAL_STAY.checkin)} — click a check-out date`
        : 'Click any open check-in & check-out dates on the calendar';
    const totGuests = CAL_STAY.adults + CAL_STAY.children;
    const quoteBody = qView
      ? `<div class="calqgrid">
          <div class="calqrows" aria-label="Hospitable checkout price breakdown">
            ${qView.rows.map((r) => `<div class="calqrow${r.cents < 0 ? ' is-disc' : ''}"><span>${esc(r.label)}</span><span>${esc(r.amount)}</span></div>`).join('')}
            <div class="calqrow is-total"><span>${esc(qView.total.label)}</span><span>${esc(qView.total.amount)}</span></div>
            ${qView.deposit ? `<div class="calqrow is-dep"><span>${esc(qView.deposit.label)}</span><span>${esc(qView.deposit.amount)}</span></div>` : ''}
          </div>
          <div class="calqnights">
            <div class="lab">Quoted nightly breakdown (verified to the cent · matches Hospitable checkout)</div>
            <div class="calqnlist">${qView.nightly.map((n) => `<span class="calqchip">${esc(md(n.date))}<b>${esc(n.amount)}</b></span>`).join('')}</div>
          </div>
        </div>`
      : CAL_QUOTE.state === 'loading'
        ? ''
        : CAL_QUOTE.state === 'error'
          ? `<div class="calqmsg">${esc(CAL_QUOTE.msg || 'Could not confirm live Hospitable checkout price right now.')}</div>`
          : '<div class="lab">Select check-in and check-out dates above to inspect Hospitable’s live checkout breakdown (nightly subtotal, cleaning fee, discounts, service fee, estimated taxes, total, and refundable security deposit).</div>';

    const checkoutMirrorHtml = `<div class="calqbox" id="cal-quote-box"${CAL_QUOTE.state === 'loading' ? ' aria-busy="true"' : ''}>
      <div class="calqhd">
        <div class="calqtitle">
          <b>Hospitable Checkout Mirror</b>
          <span class="lab">${esc(stayLabel)}</span>
        </div>
        <div class="calqctrls">
          <span class="calqg">Adults <button type="button" data-calg="a" data-calv="-1"${CAL_STAY.adults <= 1 ? ' disabled' : ''} aria-label="Fewer adults">−</button><b>${CAL_STAY.adults}</b><button type="button" data-calg="a" data-calv="1"${totGuests >= 8 ? ' disabled' : ''} aria-label="More adults">+</button></span>
          <span class="calqg">Children <button type="button" data-calg="c" data-calv="-1"${CAL_STAY.children <= 0 ? ' disabled' : ''} aria-label="Fewer children">−</button><b>${CAL_STAY.children}</b><button type="button" data-calg="c" data-calv="1"${totGuests >= 8 ? ' disabled' : ''} aria-label="More children">+</button></span>
          ${CAL_STAY.checkin ? '<button type="button" class="btn calbtn" data-calclear="1">Clear</button>' : ''}
          ${qView && CAL_QUOTE.checkoutUrl ? `<a class="calqcta" href="${esc(CAL_QUOTE.checkoutUrl)}" target="_blank" rel="noopener noreferrer">Open Hospitable Checkout →</a>` : ''}
        </div>
      </div>
      ${CAL_STAY.msg ? `<div class="calqmsg">${esc(CAL_STAY.msg)}</div>` : ''}
      ${quoteBody}
    </div>`;

    const staysList = (cyc.stays || []).slice(0, 12);
    const staysHeading = cyc.stays_kind === 'upcoming'
      ? `Upcoming Hospitable Reservations <span class="lab">(${staysList.length} upcoming in ${esc(cyc.short_label)})</span>`
      : `Hospitable Reservations in Cycle <span class="lab">(latest ${staysList.length} of ${sum.stays_count ?? staysList.length} paid stays in ${esc(cyc.short_label)})</span>`;
    const staysHtml = staysList.length
      ? `<div class="calstays">
          <div class="spboxhd">${staysHeading}</div>
          <div class="tw"><table class="mini caltbl"><thead><tr><th>Dates</th><th>Nights</th><th>Channel</th><th>Avg / Night</th><th>Total Payout</th><th>Booked</th></tr></thead><tbody>${staysList.map((s) => {
            const badge = s.owner_stay
              ? '<span class="calch st-owner">Owner Stay</span>'
              : `<span class="calch ${platCls(s.platform)}">${esc(platName(s.platform))}</span>`;
            const liveTag = s.in_progress ? ' <span class="tag t-OK">In house</span>' : '';
            return `<tr>
              <td><b>${esc(md(s.arrive))} – ${esc(md(s.depart))}</b>${liveTag}</td>
              <td>${s.nights}n</td>
              <td>${badge}</td>
              <td>${s.owner_stay ? '—' : usd(s.nightly_rate)}</td>
              <td><b>${s.owner_stay ? '—' : usd(s.total_rev)}</b></td>
              <td>${s.booked ? `${esc(md(s.booked))}${s.lead_days != null ? ` (${s.lead_days}d lead)` : ''}` : '—'}</td>
            </tr>`;
          }).join('')}</tbody></table></div>
        </div>`
      : `<div class="calstays"><div class="lab">No reservations recorded in ${esc(cyc.label)}.</div></div>`;

    const cycleBox = `<div class="seg calseg" role="group" aria-label="Annual October-to-September cycle">${cycleYears.map((yr) => {
      const c = hc.cycles[yr];
      return `<button type="button" data-calcycle="${esc(yr)}" class="${yr === CAL_CYCLE ? 'on' : ''}">${esc(c ? c.short_label : yr)}</button>`;
    }).join('')}</div>`;

    const isDefaultPos = CAL_OFFSET === (cyc.default_offset ?? 0);
    const resetLabel = cyc.is_current ? 'Today' : 'Oct';

    return `<section id="calendar">
      <div class="sechd">
        <h2>Hospitable Calendar · ${esc(cyc.short_label)}</h2>
        <div class="calnav" role="group" aria-label="Calendar cycle and 3-month carousel navigation">
          ${cycleBox}
          <button type="button" class="btn calbtn" data-calnav="-1"${CAL_OFFSET <= 0 ? ' disabled' : ''} aria-label="Previous month">← Prev</button>
          <span class="calwin">${esc(winLabel)}</span>
          <button type="button" class="btn calbtn" data-calnav="1"${CAL_OFFSET >= maxOff ? ' disabled' : ''} aria-label="Next month">Next →</button>
          <button type="button" class="btn calbtn" data-calnav="reset"${isDefaultPos ? ' disabled' : ''}>${resetLabel}</button>
        </div>
      </div>
      <div class="card">
        <div class="leadline">${esc(leadLine)}</div>
        <div class="mgrid4">
          <div class="mcell"><span>Cycle Booked</span><b class="g">${sum.booked_nights ?? 0}n</b><em>${sum.occupancy_pct ?? 0}% Occupancy · ${sum.stays_count ?? 0} stays</em></div>
          <div class="mcell"><span>Cycle Revenue</span><b>${usd(sum.booked_rev)}</b><em>${esc(cyc.label)}</em></div>
          <div class="mcell"><span>Open Nights</span><b class="ac">${sum.open_nights ?? 0}n</b><em>${cyc.is_current ? 'Available / unbooked in cycle' : 'Unbooked in cycle'}</em></div>
          <div class="mcell"><span>Blocked / Owner</span><b>${(sum.blocked_nights || 0) + (sum.owner_nights || 0)}n</b><em>${sum.owner_nights || 0} owner · ${sum.blocked_nights || 0} blk${sum.window_nights ? ` · ${sum.window_nights} window` : ''}</em></div>
        </div>
        <div class="calstage">
          <button type="button" class="calarrow" data-calnav="-1"${CAL_OFFSET <= 0 ? ' disabled' : ''} aria-label="Slide calendar backward one month" title="Previous month">‹</button>
          <div class="calgrid3">${shown.map(renderMonth).join('')}</div>
          <button type="button" class="calarrow" data-calnav="1"${CAL_OFFSET >= maxOff ? ' disabled' : ''} aria-label="Slide calendar forward one month" title="Next month">›</button>
        </div>
        <div class="calleg">
          <span><i class="sw p-abnb"></i>Airbnb</span>
          <span><i class="sw p-dir"></i>Direct Book</span>
          <span><i class="sw p-vrbo"></i>Vrbo</span>
          <span><i class="sw p-other"></i>Other Channel</span>
          <span><i class="sw st-owner"></i>Owner Stay</span>
          <span><i class="sw st-blocked"></i>Blocked</span>
          <span><i class="sw st-window"></i>Outside Window</span>
          <span><i class="sw st-open"></i>Open + Hospitable Rate</span>
          <span><i class="sw sw-hol"></i>Ullr Fest week, Christmas week, and New Year week</span>
          <span><i class="sw sw-ev"></i>Peak / Festival</span>
          <span><i class="sw sw-td"></i>Today</span>
        </div>
        ${checkoutMirrorHtml}
        ${staysHtml}
        <div class="note">Pulled read-only from ${esc(syncText)}. Single annual cycle (${esc(cyc.label)}), automatically rolling forward every October 1. Hover any date for stay or min-stay details.</div>
      </div>
    </section>`;
  },

  // Stage 2: Pricing Playbook — Primary pricing decision first, then peak events, tactical plays, and strategy
  pricing() {
    const p = B.pnl;
    const ro = B.revops || {}, evs = ro.events || [], sp = ro.snow_pricing, mf = ro.midweek_filler;
    const bi = (B.borrowed || []).slice(0, 2), st = B.strategy || [];

    const pnlCard = p ? (() => {
      const a = p.strategy_a, b = p.strategy_b, be = p.break_even, tm = p.typical_month;
      const winTag = (side) => (p.winner === side ? '<span class="tag t-OK">Recommended</span>' : '<span class="tag">Alternative</span>');
      const netCls = (n) => (n >= 0 ? 'g' : 'r');
      const signedUsd = (n) => (n < 0 ? `−${usd(Math.abs(n))}` : usd(n));
      return `<div class="card" id="pnl">
        <h3>Weekend vs. Weekday Pricing Decision · Typical 30-day month (${tm.booked_nights} booked / ${tm.empty_nights} empty avg)</h3>
        <div class="grid cols2 pnlgrid">
          <div class="pnlbox${p.winner === 'A' ? ' win' : ''}">
            <div class="pnlhd"><b>Strategy A · Hold Higher Weekend Rates</b>${winTag('A')}</div>
            <div class="lab">Keep prices high around ${usd(a.rate)}/night and count on weekends (${a.booked_nights} booked, ${a.empty_nights} empty nights).</div>
            <div class="rlist">
              <div class="rrow"><span>Monthly income</span><b>${usd(a.revenue)}</b></div>
              <div class="rrow"><span>Costs (including ${usd(a.fixed_costs)} in empty-night bills)</span><b>${usd(a.total_costs)}</b></div>
              <div class="rrow pnlnet"><span>Estimated monthly take-home</span><b class="${netCls(a.net)}">${signedUsd(a.net)}</b></div>
            </div>
          </div>
          <div class="pnlbox${p.winner === 'B' ? ' win' : ''}">
            <div class="pnlhd"><b>Strategy B · Lower Weekday Rates to Fill More Nights</b>${winTag('B')}</div>
            <div class="lab">Keep weekends strong (${usd(b.weekend_rate)}) and drop open weekdays to ${usd(b.weekday_rate)} to book ${b.booked_nights} nights (${b.empty_nights} empty).</div>
            <div class="rlist">
              <div class="rrow"><span>Monthly income</span><b>${usd(b.revenue)}</b></div>
              <div class="rrow"><span>Costs (including ${usd(b.fixed_costs)} in empty-night bills)</span><b>${usd(b.total_costs)}</b></div>
              <div class="rrow pnlnet"><span>Estimated monthly take-home</span><b class="${netCls(b.net)}">${signedUsd(b.net)}</b></div>
            </div>
          </div>
        </div>
        <div class="pnlbe"><b>Break-even empty nights:</b> If lowering rates keeps empty nights to <b>${be.overtake_empty_nights} or fewer</b> in a month (${be.booked_nights + 1}+ booked nights), Strategy B puts more money in your pocket. If the month still ends up with <b>${be.empty_nights} or more empty nights</b>, holding your higher weekend rate wins.</div>
        <div class="pnlcall"><b>Bottom line:</b> ${esc(p.recommendation)}</div>
        <div class="note">Based on your past 12 months of actual bookings and live calendar prices. Fixed bills (~${usd(p.fixed_empty_costs)}/month, about ${usd(p.fixed_per_empty_day)}/day for utilities, taxes, snow removal, hot tub, and insurance) still apply on empty nights; mortgage payments are not included.</div>
      </div>`;
    })() : '';

    const eventsHtml = evs.length ? `<div class="card"><h3>Peak-Event Scorecard · Next 12 Months</h3>
      <div class="evgrid">${evs.map((e) => {
        const cls = e.status === 'LOCKED' ? 'locked' : e.status === 'PARTIAL' ? 'partial' : 'open';
        const rateTxt = e.booked_adr ? `Booked ${usd(e.booked_adr)}` : (e.open_list ? `List ${usd(e.open_list)}` : '—');
        const mktTxt = e.mkt_3br_p90 ? `Top 10%: ${usd(e.mkt_3br_p90)}` : (e.mkt_3br_med ? `Med: ${usd(e.mkt_3br_med)}` : `in ${e.days_out}d`);
        return `<div class="evcard ${cls}"><div class="evtop"><b>${esc(e.name)}</b><span class="evst ${cls}">${e.status}</span></div>
          <div class="evdt">${esc(e.dates)} · ${e.booked}/${e.nights}n${e.sub ? ` · ${esc(e.sub)}` : ''}</div>
          <div class="evrt"><b>${rateTxt}</b><span class="lab">${mktTxt}</span></div></div>`;
      }).join('')}</div>
      <div class="note">Key Breckenridge demand windows over the next 12 months. Locked = 100% booked; Open = 0 booked (compare list vs 3BR Top 10% where PriceLabs feed covers dates).</div></div>` : '';

    const snowCard = sp ? (() => {
      const roadCls = sp.road_alert ? 'a' : 'g';
      const rows = (sp.windows || []).length
        ? sp.windows.map((w) => {
          const tCls = w.tier === 'Powder Day' ? 'g' : w.tier === 'Fresh Snow' ? 'ac' : 'lab';
          const dTxt = w.delta === 0 ? 'hold' : `${sgn(w.delta)}$${Math.abs(w.delta)} (${sgn(w.delta_pct)}${Math.abs(w.delta_pct)}%)`;
          return `<div class="rrow"><span><b>${esc(md(w.date))}</b> · <span class="${tCls}">${esc(w.tier)}</span>${w.snow_in > 0 ? ` (${w.snow_in}″)` : ''}</span><span>${usd(w.cur_rate)} → <b class="${w.delta > 0 ? 'g' : w.delta < 0 ? 'a' : ''}">${usd(w.suggested_rate)}</b> <span class="lab">${dTxt}</span></span></div>`;
        }).join('')
        : '<div class="lab">No open nights in the next 10-day snow forecast window.</div>';
      return `<div class="card"><h3>Snowpack &amp; Powder Dynamic Pricing</h3>
        <div class="mgrid3">
          <div class="mcell"><span>SNOTEL Snowpack</span><b class="${sp.pct_normal != null && sp.pct_normal < 85 ? 'a' : 'g'}">${sp.pct_normal != null ? `${sp.pct_normal}%` : '—'}</b><em>${esc(sp.regime)}${sp.base_in != null ? ` · ${sp.base_in}″ base` : ''}</em></div>
          <div class="mcell"><span>Powder vs Flat Play</span><b>+${sp.powder_bump_pct}% / ${sp.flat_adj_pct}%</b><em>10d snow: ${sp.forecast_snow_10d}″ · ${sp.floor ? `$${sp.floor} floor` : ''}</em></div>
          <div class="mcell"><span>CDOT I-70 / US-285</span><b class="${roadCls}">${esc(sp.road_status)}</b><em>${sp.runs_pct != null ? `${sp.runs_pct}% terrain open` : 'Live corridor check'}</em></div>
        </div>
        <div class="rlist">${rows}</div>
        <div class="note">Display-only rate ideas tied to live Hoosier Pass SNOTEL, OnTheSnow base/terrain, 10-day snow forecast, CDOT corridors, and your ${usd(sp.floor)} PriceLabs floor.</div></div>`;
    })() : '';

    const fillerCard = mf ? (() => {
      const gapRows = (mf.gaps || []).length
        ? mf.gaps.map((g) => `<div class="rrow"><span><b>${esc(g.from)}${g.from !== g.to ? `–${esc(g.to)}` : ''}</b> (${g.nights}n) · <span class="lab">${esc(g.promo)}</span></span><span>${usd(g.list_avg)} → <b class="ac">${usd(g.filler_rate)}/n</b> <span class="lab">(${usd(g.est_total)})</span></span></div>`).join('')
        : '<div class="g goodmsg">No open Tue–Thu gaps in the next 60 days.</div>';
      return `<div class="card"><h3>Midweek Filler Program (Tue–Thu Gaps)</h3>
        <div class="mgrid3">
          <div class="mcell"><span>Open Tue–Thu (60d)</span><b class="${mf.open_nights > 12 ? 'a' : 'g'}">${mf.open_nights}/${mf.total_nights}n</b><em>${mf.occupancy_pct}% midweek occupancy</em></div>
          <div class="mcell"><span>Est. Rev / Empty Night</span><b class="ac">${usd(mf.est_per_night)}</b><em>vs ${usd(mf.avg_list)} avg list (${usd(mf.floor)} floor)</em></div>
          <div class="mcell"><span>Fill-Half Upside</span><b class="g">${usd(mf.half_fill_rev)}</b><em>Full fill: ${usd(mf.full_fill_rev)}</em></div>
        </div>
        <div class="rlist">${gapRows}</div>
        <div class="note">Targets empty Tuesday–Thursday nights over the next 60 days with lead-time promo plays bounded above your ${usd(mf.floor)} floor. Display only.</div></div>`;
    })() : '';

    const stratCard = `<div class="card" id="strategy"><h3>Strategy</h3>
      <ul class="bul">${st.map((b) => `<li><div class="k">${esc(b.k)}<em>${esc(b.num)}</em></div><div class="t">${esc(b.text)}</div></li>`).join('') || '<li><div class="t lab">No data-driven bullets today.</div></li>'}</ul>
      ${bi.length ? `<div class="borrow">${bi.map((x) => `<div><b>Borrowed ·</b> ${esc(x.idea)} <span class="lab">(${esc(x.borrowed_from)})</span>: ${esc(x.how)}</div>`).join('')}</div>` : ''}
    </div>`;

    const spLoop = B.surgical_pricing;
    const surgicalCard = spLoop && spLoop.plan ? (() => {
      const pl = spLoop.plan, lg = spLoop.learning || {};
      const drv = pl.active_drivers || {};
      const topMove = (pl.top_moves || [])[0];
      const evNames = (drv.upcoming_events || []).map((e) => e.name).slice(0, 2).join(' · ') || 'No peak festival in window';
      const leadSentence = (() => {
        if (pl.raise_count > 0 && pl.lower_count > 0) {
          return `Surgical plan ranked ${pl.actionable_count} specific open nights using live Summit County events, weather/snow, lead-time curves, and your ${lg.overall_hit_rate_pct != null ? `${lg.overall_hit_rate_pct}%` : 'live'} historical learning accuracy — raise ${pl.raise_count} high-demand night${pl.raise_count === 1 ? '' : 's'} and trim ${pl.lower_count} quiet night${pl.lower_count === 1 ? '' : 's'} above your ${usd(pl.floor)} floor.`;
        }
        if (pl.raise_count > 0) return `Demand signals favor holding or raising ${pl.raise_count} specific high-demand night${pl.raise_count === 1 ? '' : 's'} — leave quiet dates alone unless they approach your booking window.`;
        if (pl.lower_count > 0) return `Focus cuts surgically on ${pl.lower_count} specific open weekday/quiet night${pl.lower_count === 1 ? '' : 's'} above your ${usd(pl.floor)} floor while keeping peak weekends protected.`;
        return 'Open nights over the next 45 days are already aligned with local events, weather, and comps — hold current rates steady.';
      })();

      const actCls = (a) => (a === 'raise' ? 'sp-raise' : a === 'lower' ? 'sp-lower' : 'sp-hold');
      const actLabel = (a) => (a === 'raise' ? 'RAISE' : a === 'lower' ? 'LOWER' : 'HOLD');
      const actWord = (a) => (a === 'raise' ? 'Raise' : a === 'lower' ? 'Lower' : 'Hold');
      const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      const isoUtc = (iso) => {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
        return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null;
      };
      const utcIso = (utc) => {
        const d = new Date(utc);
        return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
      };
      const rankByDate = new Map((pl.top_moves || []).map((m, idx) => [m.stay_date, idx + 1]));
      const nights = (Array.isArray(pl.calendar_nights) && pl.calendar_nights.length ? pl.calendar_nights : (pl.top_moves || []))
        .filter((n) => n && isoUtc(n.stay_date) != null)
        .slice()
        .sort((a, b) => (a.stay_date < b.stay_date ? -1 : 1));
      const weekGrid = (() => {
        if (!nights.length) return '<div class="lab">No open nights found in the next 45 days.</div>';
        const byDate = new Map(nights.map((n) => [n.stay_date, n]));
        const counts = nights.reduce((acc, n) => {
          const key = n.action === 'raise' || n.action === 'lower' ? n.action : 'hold';
          acc[key] += 1;
          return acc;
        }, { raise: 0, lower: 0, hold: 0 });
        let cursor = isoUtc(nights[0].stay_date);
        let end = isoUtc(nights[nights.length - 1].stay_date);
        cursor -= new Date(cursor).getUTCDay() * 86400000;
        end += (6 - new Date(end).getUTCDay()) * 86400000;
        const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const legend = `<div class="wklegend" aria-label="Rate change categories">
          <span class="wkkey raise"><i></i>Raise ${counts.raise}</span>
          <span class="wkkey lower"><i></i>Lower ${counts.lower}</span>
          <span class="wkkey hold"><i></i>Hold ${counts.hold}</span>
          <span class="wkkey empty"><i></i>No open night</span>
        </div>`;
        const head = `<div class="wkhead">${WEEKDAYS.map((name) => `<span>${name}</span>`).join('')}</div>`;
        const weeks = [];
        for (let weekStart = cursor; weekStart <= end; weekStart += 7 * 86400000) {
          const days = [];
          for (let i = 0; i < 7; i++) {
            const iso = utcIso(weekStart + i * 86400000);
            const night = byDate.get(iso);
            const when = `${SHORT[i]} ${md(iso)}`;
            if (!night) {
              days.push(`<div class="wkday wkempty" title="No open-night rate change"><span class="wkwhen">${esc(when)}</span></div>`);
              continue;
            }
            const rank = rankByDate.get(iso);
            const action = night.action || 'hold';
            const changed = night.delta_pct !== 0 && night.current_rate !== night.suggested_rate;
            const change = `${sgn(night.delta_pct)}${Math.abs(night.delta_pct)}%`;
            const price = changed
              ? `<span class="wkprice"><span class="wkcur">${usd(night.current_rate)}</span> → <b class="wknew">${usd(night.suggested_rate)}</b></span>`
              : `<span class="wkprice"><b>${usd(night.current_rate)}</b></span>`;
            const tip = [
              rank ? `Rank ${rank}` : '',
              `${WEEKDAYS[i]} ${md(iso)}`,
              `${actWord(action)} from ${usd(night.current_rate)} to ${usd(night.suggested_rate)}${changed ? `, ${change}` : ', no change'}`,
              night.event_signal,
              night.weather_signal,
              night.reasoning,
            ].filter(Boolean).join('. ');
            days.push(`<div class="wkday ${esc(action)}" title="${esc(tip)}">
              <span class="wktopline"><span class="wkwhen">${esc(when)}</span>${rank ? `<span class="wkrank">${rank}</span>` : ''}</span>
              <span class="wkactline"><b class="wkact ${actCls(action)}">${actWord(action)}</b>${changed ? `<b class="wkdelta">${esc(change)}</b>` : ''}</span>
              ${price}
              ${night.event_signal ? `<span class="wksig">${esc(night.event_signal)}</span>` : ''}
              ${night.weather_signal ? `<span class="wksig wkweather">${esc(night.weather_signal)}</span>` : ''}
            </div>`);
          }
          weeks.push(`<div class="wkweek">${days.join('')}</div>`);
        }
        return `<div class="wkcal">${legend}${head}${weeks.join('')}</div>`;
      })();

      const kindWords = {
        'Event + Powder Surge': 'Raise the rate when a festival lines up with fresh snow',
        'Peak Event Hold': 'Keep the rate firm on a major holiday or festival',
        'Weekend Rate Protection': 'Keep Friday and Saturday rates firm',
        'Urgent Midweek Fill': 'Lower a quiet weekday that is coming up soon',
        'Comp Gap Defense': 'Adjust when nearby homes are priced far from yours',
        'Quiet Season Fill': 'Lower the rate in a slow season',
      };
      const weightRows = (lg.weights || []).map((w) => {
        const mult = Number(w.weight_multiplier);
        const trust = mult >= 1.08 ? 'Trusted more' : mult <= 0.92 ? 'Trusted less' : 'Trusted the same';
        const wCls = mult >= 1.08 ? 'g' : mult <= 0.92 ? 'a' : '';
        const checked = w.scored_count ? `${w.scored_count} ${w.scored_count === 1 ? 'night' : 'nights'}` : 'Not checked yet';
        const worked = w.scored_count ? `${w.hit_rate_pct} percent` : 'Not checked yet';
        return `<tr>
          <td><b>${esc(kindWords[w.label] || w.label)}</b></td>
          <td>${checked}</td>
          <td>${worked}</td>
          <td><b class="${wCls}">${trust}</b><span class="lab">${mult.toFixed(2)} times a normal suggestion</span></td>
        </tr>`;
      }).join('');

      const scoredRows = (lg.recent_scored || []).map((r) => {
        const stCls = r.outcome_label === 'win' ? 'g' : r.outcome_label === 'miss' ? 'r' : 'a';
        const stTxt = r.outcome_label === 'win' ? 'This worked' : r.outcome_label === 'miss' ? 'This did not work' : 'This partly worked';
        const resTxt = r.actual_booked ? `The night booked at ${usd(r.actual_rate)}` : 'The night stayed empty';
        return `<div class="rrow">
          <span><b>${esc(md(r.stay_date))}</b> · <span class="${stCls}">${stTxt}</span> · ${actWord(r.action)} from ${usd(r.current_rate)} to ${usd(r.suggested_rate)}${r.event_signal ? ` (${esc(r.event_signal)})` : ''}</span>
          <span><b>${resTxt}</b></span>
        </div>`;
      }).join('') || '<div class="lab">Past recommendations auto-score here the morning after each stay night passes.</div>';

      return `<div class="card" id="surgical">
        <h3>Surgical Weekly Pricing Plan &amp; Self-Learning Loop</h3>
        <div class="leadline">${esc(leadSentence)}</div>
        <div class="mgrid3">
          <div class="mcell"><span>Top Ranked Move</span><b class="${topMove && topMove.action === 'raise' ? 'g' : topMove && topMove.action === 'lower' ? 'ac' : ''}">${topMove ? `${actLabel(topMove.action)} ${esc(topMove.date_label)}` : 'Hold steady'}</b><em>${topMove ? `${usd(topMove.current_rate)} → ${usd(topMove.suggested_rate)} · score ${topMove.priority_score}` : `${pl.open_nights_scanned} open nights scanned`}</em></div>
          <div class="mcell"><span>Learning Accuracy</span><b class="${lg.overall_hit_rate_pct != null && lg.overall_hit_rate_pct >= 60 ? 'g' : 'a'}">${lg.overall_hit_rate_pct != null ? `${lg.overall_hit_rate_pct}%` : '—'}</b><em>${lg.total_scored || 0} scored · ${lg.total_logged || 0} logged in D1</em></div>
          <div class="mcell"><span>Live Event &amp; Weather Drivers</span><b>${drv.snow_10d_in != null ? `${drv.snow_10d_in}″ 10d snow` : 'Seasonal'}</b><em>${esc(evNames)} · ${esc(drv.road_status || 'I-70 clear')}</em></div>
        </div>
        ${weekGrid}
        <div class="grid cols2 spfoot">
          <div class="spbox">
            <div class="spboxhd">How past suggestions earn trust</div>
            <p class="leadline">Each suggestion is remembered. After that night passes, it is checked against what actually happened. Suggestions that work get trusted more the next time.</p>
            <table class="mini trusttbl"><thead><tr><th>Kind of suggestion</th><th>Nights checked</th><th>Share that worked</th><th>Trust now</th></tr></thead><tbody>${weightRows}</tbody></table>
          </div>
          <div class="spbox">
            <div class="spboxhd">Nights already checked</div>
            <p class="leadline">These are suggestions from nights that have already passed, next to what actually happened.</p>
            <div class="rlist">${scoredRows}</div>
          </div>
        </div>
        <div class="note">Each suggestion is remembered, then checked against whether the night booked. Suggestions that work get trusted more next time. This page only shows ideas. It does not change your rates by itself.</div>
      </div>`;
    })() : '';

    return `<section id="pricing">
      ${pnlCard}
      ${surgicalCard}
      ${eventsHtml}
      <div class="grid cols2">${snowCard}${fillerCard}</div>
      ${stratCard}</section>`;
  },

  // Stage 3: Booking Pace & Business Health — Supporting demand, conversion, and historical reference
  pace() {
    const dp = B.sources.daily_sync && !B.sources.daily_sync.stale ? B.sources.daily_sync.pace : null, p = B.pl, p3 = B.pace_3yr;
    const ro = B.revops || {}, pk = ro.pickup, wm = ro.wknd_mid, gp = ro.gap_risk;
    const biz = B.business || {}, cv = biz.conversion, cn = biz.cancels;
    const curYr = Number(String(B.today || '2026').slice(0, 4));

    const getPace = (w) => {
      const w3 = p3 && p3.windows ? p3.windows.find((x) => x.window === w) : null;
      const [y0, y1, y2] = p3 ? p3.years : [2024, 2025, 2026];
      const c = dp && dp[w] ? dp[w].cur_pct : (w3 && w3.by_year[y2] != null ? w3.by_year[y2] : p ? p.occ[w] : null);
      const ly = dp && dp[w] ? dp[w].ly_pct : (w3 && w3.by_year[y1] != null ? w3.by_year[y1] : p ? p.stly[w] : null);
      const y2ago = w3 ? w3.by_year[y0] : null;
      const gap = c != null && ly != null ? Math.round(c - ly) : null;
      return { y0, y1, y2, c, ly, y2ago, gap };
    };
    const tile = (w) => {
      const { y0, y1, c, ly, y2ago, gap } = getPace(w);
      return `<div class="p"><span>Next ${w} nights booked</span><b class="${gap != null && gap < -2 ? 'r' : gap != null && gap > 2 ? 'g' : ''}">${pct(c)}</b>
        <div class="bar"><i class="ly" data-w="${ly || 0}"></i><i class="me" data-w="${c || 0}"></i></div>
        <span>${ly != null ? `${y1}: ${pct(ly)}` : ''}${y2ago != null ? ` · ${y0}: ${pct(y2ago)}` : ''}${gap != null ? ` · <b class="${gap < 0 ? 'r' : 'g'}">${sgn(gap)}${Math.abs(gap)} pts</b>` : ''}</span></div>`;
    };
    const paceLead = (() => {
      const p30 = getPace(30), p60 = getPace(60);
      if (p30.gap != null && p30.gap < -5) {
        return p60.gap != null && p60.gap >= 0
          ? 'Near-term bookings are behind last year while further-out months look solid — focus discounts on open nights in the next 30 days and leave later months alone.'
          : 'Bookings are running behind last year across the next two months — fill empty midweek nights first before cutting weekend prices.';
      }
      if (p30.gap != null && p30.gap > 5) return 'Near-term bookings are ahead of last year — hold your asking prices firm on remaining open dates.';
      return 'Booking pace is tracking close to last year — stay steady on weekends and watch open midweek gaps.';
    })();

    const paceCard = `<div class="card"><h3>3-Year Booking Pace (2024 vs 2025 vs 2026)</h3>
      <div class="leadline">${esc(paceLead)}</div>
      <div class="pace">${tile(30)}${tile(60)}${tile(90)}</div>
      ${pace3YrChart(p3)}
      <div class="note">Monthly occupancy booked by this exact day of year across 2024, 2025, and 2026 (Hospitable paid stays).</div></div>`;

    const convCard = cv ? (() => {
      const badge = (v) => (v == null ? '—' : `<b class="${v >= 1.0 ? 'g' : v >= 0.8 ? 'a' : 'r'}">${v.toFixed(2)}×</b>`);
      const diagCls = cv.sev === 'ok' ? 'g' : cv.sev === 'med' ? 'a' : 'r';
      const occ30Sub = cv.me_occ30 != null && cv.mkt_occ30 != null ? `${cv.me_occ30}% vs ${cv.mkt_occ30}% mkt (MPI)` : '1.00× = market avg';
      const adrSub = cv.me_adr != null && cv.mkt_adr != null ? `${usd(cv.me_adr)} vs ${usd(cv.mkt_adr)} 3BR mkt` : 'vs Breck 3BR mkt';
      const occ60Txt = cv.me_occ60 != null && cv.mkt_occ60 != null ? ` (${cv.me_occ60}% vs ${cv.mkt_occ60}%)` : '';
      const rankTxt = cv.comp_rank ? `#${cv.comp_rank.rank} of ${cv.comp_rank.total}${cv.comp_rank.me_booked30 != null ? ` (${cv.comp_rank.me_booked30}/30n)` : ''}` : '—';
      const rgiExplain = cv.rgi != null && cv.mpi30 != null && cv.adr_index != null && cv.me_occ30 != null && cv.mkt_occ30 != null
        ? `Your revenue per available night is ${Math.round(cv.rgi * 100)}% of the Breck 3BR market average because ${cv.me_occ30}% occupancy (${cv.mpi30.toFixed(2)}× the ${cv.mkt_occ30}% market average) times a ${cv.adr_index.toFixed(2)}× rate index (${usd(cv.me_adr)} vs ${usd(cv.mkt_adr)}) equals ${cv.rgi.toFixed(2)}×.`
        : '1.00× = Breckenridge 3BR market average.';
      return `<div class="card"><h3>Price vs. Occupancy Position</h3>
        <div class="mgrid3">
          <div class="mcell"><span>30d Occupancy</span>${badge(cv.mpi30)}<em>${occ30Sub}</em></div>
          <div class="mcell"><span>Nightly Price</span>${badge(cv.adr_index)}<em>${adrSub}</em></div>
          <div class="mcell"><span>Revenue Score</span>${badge(cv.rgi)}<em>Occupancy × Price (RGI)</em></div>
        </div>
        <div class="rlist">
          <div class="rrow"><span>Next 60-Day Occupancy vs. Market${occ60Txt}</span>${badge(cv.mpi60)}</div>
          <div class="rrow"><span>Booked Nights Rank vs. Your 10 Comps (30d)</span><b>${rankTxt}</b></div>
          <div class="rrow"><span class="${diagCls}"><b>${esc(cv.diagnosis)}</b></span></div>
        </div>
        <div class="note">${esc(rgiExplain)} Comp calendars include owner blocks as unavailable nights.</div></div>`;
    })() : '';

    const pickupHtml = pk ? (() => {
      const w30 = (pk.windows || []).find((x) => x.window === 30);
      const d30 = w30 ? w30.rev_delta : null;
      const pickupLead = d30 != null && d30 < 0
        ? 'New bookings have slowed down compared to the same dates last year — test a midweek rate drop or shorter stay minimum to spark fresh bookings.'
        : d30 != null && d30 > 0
          ? 'Fresh bookings are coming in faster than last year — keep your rates steady while demand is strong.'
          : 'Recent booking momentum matches last year — stay the course and review any quiet weeks ahead.';
      const cells = (pk.windows || []).map((w) => {
        const cur = (w.by_year && w.by_year[curYr]) || { stays: 0, nights: 0, rev: 0 };
        const ly = (w.by_year && w.by_year[curYr - 1]) || { stays: 0, nights: 0, rev: 0 };
        const d = w.rev_delta;
        return `<div class="mcell"><span>Last ${w.window}d</span><b>${usd(cur.rev)}</b><em>${cur.stays} bk · ${cur.nights}n</em><em class="${d == null ? 'lab' : d >= 0 ? 'g' : 'r'}">${d != null ? `${sgn(d)}${usd(Math.abs(d))} vs LY` : `LY ${usd(ly.rev)}`}</em></div>`;
      }).join('');
      const rec = (pk.recent || []).slice(0, 4).map((r) => `<div class="rrow"><span>${esc(md(r.booked))} · <b>${esc(r.platform)}</b></span><span>${esc(md(r.arrive))} (${r.nights}n)</span><b>${usd(r.rev)}</b></div>`).join('');
      return `<div class="card"><h3>Booking Pickup Velocity (7d / 14d / 30d)</h3>
        <div class="leadline">${esc(pickupLead)}</div>
        <div class="mgrid3">${cells}</div>
        ${rec ? `<div class="rlist">${rec}</div>` : '<div class="lab">No recent bookings recorded.</div>'}
        <div class="note">New revenue booked in rolling 7/14/30d windows vs same calendar booking dates last year.</div></div>`;
    })() : '';

    const wkndHtml = wm ? (() => {
      const wkGap = (wm.ytd.wknd.occ || 0) - (wm.ytd.mid.occ || 0);
      const wkndLead = wkGap >= 8
        ? 'Weekends are filling much better than weekdays — keep Friday and Saturday prices strong and aim discounts at Sunday through Thursday.'
        : 'Weekends and weekdays are filling at a similar pace — adjust pricing across the whole week only when a specific stretch sits open.';
      return `<div class="card"><h3>Weekend vs Midweek &amp; ALOS</h3>
      <div class="leadline">${esc(wkndLead)}</div>
      <table class="mini"><thead><tr><th>Segment</th><th>YTD<br>Occupancy</th><th>YTD<br>ADR</th><th>Next 60d<br>Occupancy</th><th>Open / Avg</th></tr></thead>
      <tbody>
        <tr><td><b>Weekend</b> <span class="lab">Fri–Sat</span></td><td><b>${pct(wm.ytd.wknd.occ)}</b></td><td><b>${usd(wm.ytd.wknd.adr)}</b></td><td><b>${pct(wm.next60.wknd.occ)}</b></td><td>${wm.next60.wknd.open}n · ${usd(wm.next60.wknd.list_avg)}</td></tr>
        <tr><td><b>Midweek</b> <span class="lab">Sun–Thu</span></td><td><b>${pct(wm.ytd.mid.occ)}</b></td><td><b>${usd(wm.ytd.mid.adr)}</b></td><td><b>${pct(wm.next60.mid.occ)}</b></td><td>${wm.next60.mid.open}n · ${usd(wm.next60.mid.list_avg)}</td></tr>
      </tbody></table>
      <div class="alosbar">
        <div class="mcell"><span>ALOS ${curYr}</span><b>${wm.alos.ytd != null ? `${wm.alos.ytd}n` : '—'}</b><em>avg stay YTD</em></div>
        <div class="mcell"><span>ALOS ${curYr - 1}</span><b>${wm.alos.ly != null ? `${wm.alos.ly}n` : '—'}</b><em>last year</em></div>
        <div class="mcell"><span>ALOS ${curYr - 2}</span><b>${wm.alos.y2 != null ? `${wm.alos.y2}n` : '—'}</b><em>2 yrs ago</em></div>
      </div>
      <div class="note">Fri–Sat vs Sun–Thu pricing power and open list averages across the next 60 nights.</div></div>`;
    })() : '';

    const gapHtml = gp ? (() => {
      const items = (gp.gaps || []).slice(0, 4);
      const list = items.length
        ? items.map((g) => `<div class="rrow"><span><b class="${g.kind === 'unbookable' ? 'r' : 'a'}">${g.kind === 'unbookable' ? 'TRAPPED' : 'ORPHAN'}</b> ${esc(g.from)}–${esc(g.to)} (${g.nights}n, min ${g.min_stay}n)</span><b>${usd(g.rev)}</b></div>`).join('')
        : '<div class="g goodmsg">No unbookable min-stay traps in the next 90 days.</div>';
      return `<div class="card"><h3>Gap &amp; Min-Stay Risk + Floor Check</h3>
        <div class="mgrid3">
          <div class="mcell"><span>Trapped gaps</span><b class="${gp.unbookable_nights ? 'r' : 'g'}">${gp.unbookable_nights}n</b><em>${usd(gp.unbookable_rev)} at risk</em></div>
          <div class="mcell"><span>Orphan ≤3n</span><b class="${gp.tight_nights ? 'a' : ''}">${gp.tight_nights}n</b><em>${usd(gp.tight_rev)} open</em></div>
          <div class="mcell"><span>Floor-pinned</span><b class="${gp.floor_nights_60 > 10 ? 'a' : ''}">${gp.floor_nights_60}n</b><em>at ${usd(gp.floor_price)} floor (60d)</em></div>
        </div>
        <div class="rlist">${list}</div>
        <div class="note">Open gaps shorter than PriceLabs min_stay (unbookable) + open nights sitting on the ${usd(gp.floor_price)} floor.</div></div>`;
    })() : '';

    const leadsHtml = (() => {
      if (!p3 || !p3.leads) return '';
      const yrs = p3.years;
      const curYr2 = yrs[yrs.length - 1];
      const pills = `<div class="ldkpis">${yrs.map((y) => {
        const s = p3.leads[y] || {};
        return `<div class="ldkpi${y === curYr2 ? ' cur' : ''}"><span>${y}</span><b>${s.median_days != null ? `${s.median_days}d` : '—'}</b><em>${s.avg_days != null ? `avg ${s.avg_days}d` : 'no data'} · ${s.stays || 0} stays</em></div>`;
      }).join('')}</div>`;
      const head = `<tr><th>Window</th>${yrs.map((y) => `<th${y === curYr2 ? ' class="cur"' : ''}>${y}</th>`).join('')}</tr>`;
      const bRows = (p3.lead_buckets || []).map((bk) => `<tr><td>${esc(bk)}</td>${yrs.map((y) => {
        const d = p3.leads[y] && p3.leads[y].dist[bk];
        const pv = d ? d.pct : 0;
        return `<td${y === curYr2 ? ' class="cur"' : ''}><div class="ldv"><b>${d ? `${pv}%` : '—'}</b><span>(${d ? d.count : 0})</span></div><div class="ldbar"><i data-w="${pv}"></i></div></td>`;
      }).join('')}</tr>`).join('');
      return `<div class="card"><h3>3-Year Booking Lead-Time Curve</h3>
        ${pills}<table class="ldtbl"><thead>${head}</thead><tbody>${bRows}</tbody></table>
        <div class="note">Days between booking date and check-in across all 2024–2026 paid guest stays.</div></div>`;
    })();

    const cancelCard = cn ? (() => {
      const platName = (k) => (k === 'airbnb' ? 'Airbnb' : k === 'manual' || k === 'direct' ? 'Direct / manual' : k === 'vrbo' || k === 'homeaway' ? 'Vrbo' : k);
      const platEntries = Object.entries(cn.by_platform || {}).sort((a, b) => b[1] - a[1]);
      const plat = platEntries.map(([k, v]) => `<div class="rrow"><span>Cancelled on <b>${esc(platName(k))}</b></span><b>${v} ${v === 1 ? 'stay' : 'stays'}</b></div>`).join('');
      const leads = Object.entries(cn.by_lead || {}).filter(([, v]) => v > 0).map(([k, v]) => `${k} before: ${v}`).join(' · ');
      const unsold = Math.max(0, (cn.cancelled_nights || 0) - (cn.rebooked_nights || 0));
      return `<div class="card"><h3>Cancellations &amp; Re-Sold Nights</h3>
        <div class="mgrid3">
          <div class="mcell"><span>Cancelled Stays</span><b class="${cn.cancel_rate_pct >= 20 ? 'a' : ''}">${cn.cancel_rate_pct ?? '—'}%</b><em>${cn.cancelled} of ${cn.accepted + cn.cancelled} bookings</em></div>
          <div class="mcell"><span>Nights Cancelled</span><b>${cn.cancelled_nights}n</b><em>Also: ${cn.denied} declined · ${cn.expired} expired</em></div>
          <div class="mcell"><span>Re-Sold to Others</span><b class="${cn.rebook_recovery_pct != null && cn.rebook_recovery_pct >= 65 ? 'g' : 'a'}">${cn.rebook_recovery_pct != null ? `${cn.rebook_recovery_pct}%` : '—'}</b><em>${cn.rebooked_nights} rebooked · ${unsold} unsold</em></div>
        </div>
        ${plat ? `<div class="rlist">${plat}</div>` : ''}
        ${leads ? `<div class="rlist sub"><div class="rrow"><span class="lab">Notice given</span><span>${esc(leads)}</span></div></div>` : ''}
        <div class="note">${cn.rebooked_nights} of ${cn.cancelled_nights} cancelled nights were later rebooked by another paying guest (${unsold} went unsold).</div></div>`;
    })() : '';

    return `<section id="pace"><h2>Booking pace</h2>
      <div class="grid cols2">${paceCard}${convCard}</div>
      <div class="grid cols3">${pickupHtml}${wkndHtml}${gapHtml}</div>
      <div class="grid cols2">${leadsHtml}${cancelCard}</div></section>`;
  },

  // 3. Market comparison — full width 10 apples-to-apples comps + Nightly / All-In 3-Night toggle
  market() {
    const rows = B.market_table || [], me = rows[0], rp = B.rp, mk = B.market, excl = B.excluded_comps || [];
    const fees = (B.revops && B.revops.fees) || { cleaning: 450, host_only: true, comp_est_cleaning: 375, comp_est_guest_fee_pct: 14.2, tax_pct: 12.275 };
    const myClean = fees.cleaning ?? 450, myGuestPct = fees.host_only ? 0 : 14.2;
    const compClean = fees.comp_est_cleaning ?? 375, compGuestPct = fees.comp_est_guest_fee_pct ?? 14.2;
    const taxPct = fees.tax_pct ?? 12.275;
    const allIn = MK_MODE === 'allin3';
    const xform = (nightly, isMe) => {
      if (nightly == null) return null;
      if (!allIn) return Math.round(nightly);
      const sub = 3 * nightly + (isMe ? myClean : compClean);
      const gFee = sub * ((isMe ? myGuestPct : compGuestPct) / 100);
      return Math.round((sub + gFee) * (1 + taxPct / 100));
    };
    const money = (n) => (n == null ? '—' : usd(n));
    const occPill = (bk, pctVal) => {
      if (bk == null) return '—';
      const p = pctVal ?? Math.round(100 * bk / 30);
      const cls = p >= 75 ? 'occ hi' : p >= 40 ? 'occ mid' : 'occ lo';
      return `<span class="${cls}">${bk}/30</span><span class="lab">${p}%</span>`;
    };
    const chg = (r) => {
      if (r.change != null) return `<span class="${r.change >= 0 ? 'g' : 'r'}">${sgn(r.change)}$${Math.abs(r.change)} (${sgn(r.change_pct)}${Math.abs(r.change_pct ?? 0)}%)</span>`;
      if (r.booked30_change != null) {
        const c = r.booked30_change;
        return `<span class="${c > 0 ? 'g' : c < 0 ? 'r' : 'lab'}">${c > 0 ? '+' : c < 0 ? '−' : ''}${Math.abs(c)} nt${Math.abs(c) === 1 ? '' : 's'}</span><span class="lab">30d pace</span>`;
      }
      return '—';
    };
    const apifyRan = Boolean(B.sources.apify && B.sources.apify.as_of && !B.sources.apify.pending);
    const meWkVal = me ? xform(me.weekend, true) : null;
    const refRowHtml = (() => {
      const nights = B.market_percentiles && B.market_percentiles.nights;
      if (!nights || !nights.length || !me) return '';
      const avgOf = (arr, fn) => { const vs = arr.map(fn).filter((x) => Number.isFinite(x)); return vs.length ? Math.round(vs.reduce((a, b) => a + b, 0) / vs.length) : null; };
      const wkNights = nights.slice(0, 3), n30 = nights.slice(0, 30), n60 = nights.slice(0, 60);
      const wkMed = xform(avgOf(wkNights, (n) => n.market && n.market['3BR'] && n.market['3BR'].median), false);
      const wkP75 = xform(avgOf(wkNights, (n) => n.market && n.market['3BR'] && n.market['3BR'].p75), false);
      const avg30Med = xform(avgOf(n30, (n) => n.market && n.market['3BR'] && n.market['3BR'].median), false);
      const avg30P75 = xform(avgOf(n30, (n) => n.market && n.market['3BR'] && n.market['3BR'].p75), false);
      const avg60Med = xform(avgOf(n60, (n) => n.market && n.market['3BR'] && n.market['3BR'].median), false);
      const avg60P75 = xform(avgOf(n60, (n) => n.market && n.market['3BR'] && n.market['3BR'].p75), false);
      const nList = nights[0] && nights[0].market && nights[0].market['3BR'] && nights[0].market['3BR'].n;
      const mktOcc30 = B.pl && B.pl.mkt && B.pl.mkt[30] != null ? Math.round(B.pl.mkt[30]) : null;
      const mktBk30 = mktOcc30 != null ? Math.round(mktOcc30 * 30 / 100) : null;
      const diff = wkMed != null && meWkVal ? wkMed - meWkVal : null;
      const diffPct = diff != null && meWkVal ? Math.round(100 * diff / meWkVal) : null;
      const dd = diff == null ? '—' : `<span class="${diff >= 0 ? 'g' : 'r'}">${sgn(diff)}$${Math.abs(diff)}</span>`;
      const dp = diffPct == null ? '—' : `<span class="${diffPct >= 0 ? 'g' : 'r'}">${sgn(diffPct)}${Math.abs(diffPct)}%</span>`;
      return `<tr class="refrow"><td><div class="nm"><span>Breck 3BR Market Reference ${L('REAL')}<small class="specs">PriceLabs · ${nList || 184} nearby 3BR listings (Median / Top 25%)</small></span></div></td><td>Breckenridge</td><td>${money(wkMed)}${wkP75 ? `<span class="lab">Top 25%: ${money(wkP75)}</span>` : ''}</td><td>${money(avg30Med)}${avg30P75 ? `<span class="lab">Top 25%: ${money(avg30P75)}</span>` : ''}</td><td>${money(avg60Med)}${avg60P75 ? `<span class="lab">Top 25%: ${money(avg60P75)}</span>` : ''}</td><td><span class="lab">benchmark</span></td><td>${dd}<span class="lab">vs median</span></td><td>${dp}</td><td>${occPill(mktBk30, mktOcc30)}</td></tr>`;
    })();
    const line = (r) => {
      if (r.kind === 'me') {
        const w = xform(r.weekend, true), a30 = xform(r.avg30, true), a60 = xform(r.avg60, true);
        return `<tr class="me"><td><div class="nm"><span>${esc(r.name)}<small class="specs">3 bedrooms, 3 bathrooms, 2,700 square feet, single-family A-frame${allIn ? ', 450 dollar cleaning fee' : ''}</small></span>${spark(r.spark, 'Breckhaus next 60 nights')}</div></td><td>${esc(r.area)}</td><td>${money(w)}<span class="lab">${esc(r.weekend_label)}${r.weekend_booked ? ' · booked' : ''}</span></td><td>${money(a30)}</td><td>${money(a60)}</td><td>${chg(r)}</td><td>—</td><td>—</td><td>${occPill(r.booked30, Math.round(100 * r.booked30 / 30))}</td></tr>`;
      }
      if (r.kind === 'placeholder') return `<tr class="ph"><td>${esc(r.name)}</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td></tr>`;
      const nm = r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.name)}</a>` : esc(r.name);
      const sqftTxt = r.sqft != null ? `, ${Number(r.sqft).toLocaleString('en-US')} square feet` : '';
      const specs = `${r.beds == null ? 'bedrooms not listed' : `${r.beds} bedrooms`}, ${r.baths == null ? 'bathrooms not listed' : `${r.baths} bathrooms`}${sqftTxt}${r.home_type ? `, ${r.home_type}` : ''}`;
      const w = xform(r.weekend, false), a30 = xform(r.avg30, false), a60 = xform(r.avg60, false);
      const diffVal = allIn ? (w != null && meWkVal ? w - meWkVal : null) : r.diff;
      const diffPct = allIn ? (diffVal != null && meWkVal ? Math.round(100 * diffVal / meWkVal) : null) : r.diff_pct;
      const dd = diffVal == null ? '—' : `<span class="${diffVal >= 0 ? 'g' : 'r'}">${sgn(diffVal)}$${Math.abs(Math.round(diffVal))}</span>`;
      const dp = diffPct == null ? '—' : `<span class="${diffPct >= 0 ? 'g' : 'r'}">${sgn(diffPct)}${Math.abs(Math.round(diffPct))}%</span>`;
      const wkCell = r.pending ? `<span class="lab">${apifyRan ? 'Booked on dates checked' : 'Pending first pull'}</span>` : `${money(w)}${r.weekend_booked && r.weekend_as_of ? `<span class="lab">booked · last ${esc(md(r.weekend_as_of))}</span>` : ''}`;
      const sparkLabel = r.spark_kind === 'booked30' ? `${r.name} 30d booked trend` : r.spark_kind === 'weekend' ? `${r.name} weekend rate` : `${r.name} 30d avg`;
      return `<tr><td><div class="nm"><span>${nm}<small class="specs">${esc(specs)}</small></span>${spark(r.spark, sparkLabel)}</div></td><td>${esc(r.area || '—')}</td><td>${wkCell}</td><td>${money(a30)}${r.stale ? `<span class="lab">as of ${esc(md(r.as_of))}</span>` : ''}</td><td>${money(a60)}</td><td>${chg(r)}</td><td>${dd}${r.diff_as_of ? `<span class="lab">last ${esc(md(r.diff_as_of))}</span>` : ''}</td><td>${dp}</td><td>${occPill(r.booked30, r.occ30_pct)}</td></tr>`;
    };
    const mkt3 = mk ? `${mk.compset.compset_size} 3-bedroom listings in PriceLabs` : '3-bedroom market';
    const modeToggle = `<div class="seg" role="group" aria-label="Price comparison mode">
      <button type="button" data-mkmode="nightly" class="${!allIn ? 'on' : ''}">Nightly Base</button>
      <button type="button" data-mkmode="allin3" class="${allIn ? 'on' : ''}">All-In 3-Night Checkout</button>
    </div>`;
    const modeNote = allIn
      ? `All-In 3-Night Checkout = 3 × nightly + cleaning ($${myClean} Breckhaus / est. $${compClean} comps) + guest service fee (${myGuestPct}% Breckhaus host-only / est. ${compGuestPct}% comps) + ${taxPct}% Breck lodging tax.`
      : 'The ten homes are the closest 3-bedroom and 4-bedroom houses and cabins. A cabin counts as a single-family residence. The target is about 2,700 square feet, 3 bathrooms, in Blue River or Bracken Ridge.';
    const mkLead = (() => {
      const comps = rows.slice(1).filter((r) => r && r.kind !== 'placeholder' && !r.pending);
      const priced = comps.map((r) => xform(r.weekend ?? r.avg30, false)).filter((v) => v != null);
      if (!meWkVal || !priced.length) return '';
      const cheaper = priced.filter((v) => v < meWkVal).length;
      return cheaper > 0
        ? `You are priced higher than ${cheaper} of ${priced.length} priced nearby cabins right now — keep leading with your sauna and hot tub on weekends, and trim open weekdays if they stay quiet.`
        : 'You are priced right in line with or below your nearby cabins — you have room to hold firm on high-demand weekends.';
    })();
    return `<section id="market"><div class="sechd"><h2>Comparable homes · ${Math.max(0, rows.length - 1)}</h2>${modeToggle}</div>
      <div class="card">${mkLead ? `<div class="leadline">${esc(mkLead)}</div>` : ''}<div class="swipe">Swipe sideways for all columns</div><div class="tw"><table class="mk"><thead><tr><th>Property</th><th>Neighborhood</th><th>${allIn ? '3-night weekend total' : 'This weekend'}</th><th>${allIn ? '3-night average, next 30 days' : '30-day average'}</th><th>${allIn ? '3-night average, next 60 days' : '60-day average'}</th><th>7-day change</th><th>Dollar difference versus Breckhaus</th><th>Percent difference</th><th>Nights booked in the next 30 days</th></tr></thead>
      <tbody>${rows.length ? line(rows[0]) + refRowHtml + rows.slice(1).map(line).join('') : ''}</tbody></table></div>
      <div class="note">${esc(modeNote)}</div>
      ${rp ? `<div class="sumline"><b>Market (${esc(mkt3)} ${L('SNAPSHOT')} ${esc(md(B.sources.revenue_pulse.as_of))}):</b> 3BR ADR ${usd(rp.adr.mkt3)}, occupancy ${rp.occ.mkt3}%, booked 60d ${rp.booked60.mkt}% · 4BR ADR ${usd(rp.adr.mkt4)}, occupancy ${rp.occ.mkt4}% · Breckhaus ADR ${usd(rp.adr.me)}, occupancy ${rp.occ.me}%, booked 60d ${rp.booked60.me}%. <b>Sauna:</b> ${esc(rp.sauna)} core comps have one${(B.tenant.amenities || []).includes('sauna') ? ', you do' : ''}.</div>` : ''}</div>
      ${plFeedCard()}</section>`;
  },

  // 4. Weather (10-day horizontal strip) + Live I-70 & US-285 Traffic + Demand Signals
  outlook() {
    const w = B.sources.weather, days = B.outlook || [], now = B.weather_now || {}, tr = B.traffic;
    const precipLabel = (d) => {
      const ch = d.precip_pct != null ? ` · ${d.precip_pct}%` : '';
      if (d.precip_type === 'mix') { const amt = d.snow_in >= 0.1 ? `${d.snow_in}″` : (d.precip_in >= 0.01 ? `${d.precip_in}″` : 'mix'); return `Mix ${amt}${ch}`; }
      if (d.precip_type === 'snow') return d.snow_in >= 0.1 ? `Snow ${d.snow_in}″${ch}` : `Snow${ch}`;
      if (d.precip_type === 'rain') return d.rain_in >= 0.01 ? `Rain ${d.rain_in}″${ch}` : `Rain${ch}`;
      if (d.precip_in >= 0.01) return `Precip ${d.precip_in}″${ch}`;
      if (d.precip_pct != null && d.precip_pct >= 15) return `${d.precip_pct}% precip`;
      return 'Dry';
    };
    const windLabel = (d) => {
      if (d.wind_mph == null) return '—';
      const dir = d.wind_dir ? ` ${d.wind_dir}` : '';
      const gust = d.wind_gust_mph != null && d.wind_gust_mph >= 25 && d.wind_gust_mph > d.wind_mph + 4 ? ` g${d.wind_gust_mph}` : '';
      return `${d.wind_mph} mph${dir}${gust}`;
    };
    const nowStrip = now.temp_f != null
      ? `<span class="nowpill">Now: <b>${now.temp_f}°F</b>${now.sky ? ` · ${esc(now.sky)}` : ''}${now.wind_mph != null ? ` · ${now.wind_mph} mph` : ''}${now.snow_depth_in != null ? ` · Snow depth ${now.snow_depth_in}″` : ''}</span>`
      : '';
    const alertStrip = (now.alerts || []).length
      ? `<div class="wxalert">${now.alerts.map((a) => `<b>NWS ${esc(a.event)}:</b> ${esc(a.headline)}`).join(' · ')}</div>`
      : '';
    const notable = days.filter((d) => d.why && (d.snow_in >= 1 || d.rain_in >= 0.1 || d.precip_type === 'mix' || (d.wind_mph != null && d.wind_mph >= 20) || (d.wind_gust_mph != null && d.wind_gust_mph >= 35) || /peak|Thanksgiving|Mild/i.test(d.why))).slice(0, 4);

    return `<section id="outlook"><h2>Weather, Live Traffic (I-70 &amp; US-285) &amp; Demand ${L(w.label)} ${nowStrip}</h2>
      <div class="card">
        <h3>10-Day Breckenridge Forecast <span class="lab">${esc((w.sources || []).join(' + '))} · sky, high/low °F, all precip &amp; chance, wind (gusts)</span></h3>
        ${alertStrip}
        <div class="wxs">${days.map((d) => {
          const dt = new Date(d.date + 'T12:00:00Z');
          const wetCls = d.precip_type && d.precip_type !== 'none' ? 's wet' : 's';
          return `<div class="wd"><b>${UTC_DOW_FMT.format(dt)} <span class="lab">${d.date.slice(5).replace('-', '/')}</span></b><div class="sky">${esc(d.sky || '—')}</div><div class="t">${d.hi ?? '—'}° <span class="lo">/ ${d.lo ?? '—'}°</span></div><div class="${wetCls}">${esc(precipLabel(d))}</div><div class="wn">${esc(windLabel(d))}</div></div>`;
        }).join('')}</div>
        ${notable.length ? `<div class="wxn">${notable.map((d) => `<div><b>${esc(md(d.date))}:</b> ${esc(d.why)}</div>`).join('')}</div>` : ''}
      </div>
      <div class="grid cols3wide">
        ${corridorCard('I-70 Mountain Corridor + CO-9', 'Golden · Idaho Springs · Georgetown · Eisenhower Tunnel · Silverthorne · Frisco · Breckenridge', tr && tr.i70, tr && tr.cotrip_live)}
        ${corridorCard('US-285 Mountain Corridor', 'Morrison · Conifer · Bailey · Kenosha Pass · Fairplay → Hoosier Pass', tr && tr.us285, tr && tr.cotrip_live)}
        ${demandCard()}
      </div></section>`;
  },

  // 5. Ideas board — 4-column widescreen grid (3 categories + Add form side-by-side)
  ideas() {
    const cats = ['marketing', 'paid ads', 'instagram'];
    return `<section id="ideas"><h2>Ideas board <span class="lab">${B.ideas.length} ideas · ranked impact ÷ effort</span></h2>
      <div class="grid cols4">
        ${cats.map((c) => `<div class="card"><h3>${c}</h3>${B.ideas.filter((i) => i.category === c).map((i) => `<div class="fl"><div class="ft"><b>${esc(stripNeedsYes(i.title))}</b><div class="lab">Impact ${i.impact} · Effort ${i.effort} · ${esc(i.author)}</div></div>
          <div class="ib">${['try', 'later', 'no'].map((st) => `<button data-idea="${i.id}" data-s="${st}" class="btn ${i.status === st ? 'sel' : ''}">${st[0].toUpperCase() + st.slice(1)}</button>`).join('')}</div></div>`).join('') || '<div class="lab">No ideas yet</div>'}</div>`).join('')}
        <div class="card" id="addcard"><h3>Add an idea</h3><form id="addidea" class="form"><div class="full"><label>Idea</label><input name="title" maxlength="200" required data-keep="ai-title"></div>
          <div><label>Category</label><select name="category">${cats.map((c) => `<option>${c}</option>`).join('')}</select></div><div><label>Who</label><select name="author"><option>Oliver</option><option>Kristine</option></select></div>
          <div><label>Impact 1–5</label><input name="impact" type="number" min="1" max="5" value="3"></div><div><label>Effort 1–5</label><input name="effort" type="number" min="1" max="5" value="2"></div><button class="full">Add</button></form></div>
      </div></section>`;
  },
};

function saveUI() {
  const m = $('#main'); if (!m.firstChild) return null;
  const o = { y: window.scrollY, vals: {} };
  m.querySelectorAll('[data-keep]').forEach((e) => { o.vals[e.dataset.keep] = e.value; });
  return o;
}
function restoreUI(o) {
  if (!o) return;
  $('#main').querySelectorAll('[data-keep]').forEach((e) => { const v = o.vals[e.dataset.keep]; if (v !== undefined) e.value = v; });
  window.scrollTo(0, o.y);
}
function computeAlertStrip(b) {
  if (!b) return [];
  const alerts = [];
  const cal = Array.isArray(b.calendar) ? b.calendar : [];
  const posPrices = cal.map((r) => Number(r.price)).filter((n) => Number.isFinite(n) && n > 0);
  const floor = (b.revops && b.revops.gap_risk && b.revops.gap_risk.floor_price)
    || (b.revops && b.revops.snow_pricing && b.revops.snow_pricing.floor)
    || (b.revops && b.revops.midweek_filler && b.revops.midweek_filler.floor)
    || (posPrices.length ? Math.round(Math.min(...posPrices)) : null);

  // 1. Suggested rate below PriceLabs floor (red)
  if (floor != null) {
    const belowCal = cal.filter((r) => Number.isFinite(Number(r.price)) && Number(r.price) > 0 && Number(r.price) < floor);
    const belowFeed = ((b.pl_feed && b.pl_feed.nights) || []).filter((n) => Number.isFinite(Number(n.my_price)) && Number(n.my_price) > 0 && Number(n.my_price) < floor);
    const belowSnow = ((b.revops && b.revops.snow_pricing && b.revops.snow_pricing.windows) || []).filter((w) => Number.isFinite(Number(w.suggested)) && Number(w.suggested) < floor);
    const belowMid = ((b.revops && b.revops.midweek_filler && b.revops.midweek_filler.plays) || []).filter((p) => Number.isFinite(Number(p.target_rate)) && Number(p.target_rate) < floor);
    const lows = [
      ...belowCal.map((r) => Number(r.price)),
      ...belowFeed.map((n) => Number(n.my_price)),
      ...belowSnow.map((w) => Number(w.suggested)),
      ...belowMid.map((p) => Number(p.target_rate)),
    ];
    if (lows.length) {
      const minRate = Math.round(Math.min(...lows));
      alerts.push({ sev: 'red', text: `Below PriceLabs floor: ${usd(minRate)} vs ${usd(floor)} floor (${lows.length} ${lows.length === 1 ? 'night' : 'nights'})` });
    }
  }

  // 2. Midweek Tue-Thu gap inside 14 days (amber)
  const todayMs = Date.parse(`${b.today}T00:00:00Z`);
  if (Number.isFinite(todayMs) && cal.length) {
    const midGaps = cal.filter((r) => {
      if (r.booked) return false;
      const ms = Date.parse(`${r.stay_date}T00:00:00Z`);
      if (!Number.isFinite(ms)) return false;
      const diffDays = Math.round((ms - todayMs) / 864e5);
      if (diffDays < 0 || diffDays >= 14) return false;
      const dow = new Date(ms).getUTCDay(); // 2=Tue, 3=Wed, 4=Thu
      return dow === 2 || dow === 3 || dow === 4;
    });
    if (midGaps.length) {
      const firstDate = md(midGaps[0].stay_date);
      alerts.push({ sev: 'amber', text: `Midweek gap (14d): ${midGaps.length} open Tue–Thu ${midGaps.length === 1 ? 'night' : 'nights'} (next ${firstDate})` });
    }
  }

  // 3. Comp property rate undercutting Breckhaus current rate (amber)
  const rows = Array.isArray(b.market_table) ? b.market_table : [];
  const me = rows[0];
  const myRate = me ? (Number.isFinite(Number(me.weekend)) ? Number(me.weekend) : Number.isFinite(Number(me.avg30)) ? Number(me.avg30) : null) : null;
  if (myRate != null) {
    const under = rows.slice(1).map((r) => {
      if (!r || r.kind === 'placeholder' || r.pending) return null;
      const rate = Number.isFinite(Number(r.weekend)) ? Number(r.weekend) : Number.isFinite(Number(r.avg30)) ? Number(r.avg30) : null;
      return rate != null && rate < myRate ? { name: r.name, rate } : null;
    }).filter(Boolean).sort((a, b2) => a.rate - b2.rate);
    if (under.length) {
      const low = under[0];
      alerts.push({ sev: 'amber', text: `Comp undercut: ${under.length} ${under.length === 1 ? 'comp' : 'comps'} below ${usd(myRate)} (low ${usd(low.rate)} · ${low.name})` });
    }
  }

  return alerts;
}

function renderAlertStrip() {
  const el = $('#alertstrip');
  if (!el) return;
  el.hidden = true;
  el.innerHTML = '';
}

let _spySecs = null, _spyLinks = null, _spyRaf = 0;
function render() {
  if (!B) return; const ui = saveUI();
  P.header();
  renderAlertStrip();
  const cockpit = $('#cockpit');
  const top = P.top();
  if (cockpit) cockpit.innerHTML = top.pin;
  $('#main').innerHTML = [
    top.open,
    `<section id="weekly"><h2>Weekly pricing and trends - Price recommendations</h2>${P.pricing()}${P.pace()}</section>`,
    P.calendar(),
    P.market(),
    P.outlook(),
    P.ideas(),
  ].join('');
  _spySecs = null;
  widths($('#main')); restoreUI(ui);
}
async function load() {
  try { B = await api('/api/bundle'); } catch (e) { if (e.message !== 'login') $('#main').innerHTML = `<div class="card err">Could not load: ${esc(e.message)}</div>`; return; }
  rebuildCalDayMap();
  if (!CAL_STAY.initialized && B && B.hospitable_calendar && B.hospitable_calendar.default_quote_stay) {
    const def = B.hospitable_calendar.default_quote_stay;
    CAL_STAY = { checkin: def.checkin, checkout: def.checkout, adults: def.adults || 2, children: def.children || 0, msg: '', initialized: true };
  }
  render();
  if (calStayKey()) fetchCalQuote(false);
}

document.addEventListener('click', async (e) => {
  const dayEl = e.target.closest('[data-calday]');
  if (dayEl) {
    pickCalDay(dayEl.dataset.calday);
    return;
  }
  const t = e.target.closest('button'); if (!t) return;
  try {
    if (t.dataset.calg) {
      const delta = Number(t.dataset.calv);
      if (t.dataset.calg === 'a') CAL_STAY.adults = Math.max(1, Math.min(8 - CAL_STAY.children, CAL_STAY.adults + delta));
      if (t.dataset.calg === 'c') CAL_STAY.children = Math.max(0, Math.min(8 - CAL_STAY.adults, CAL_STAY.children + delta));
      CAL_STAY.msg = '';
      if (calStayKey()) fetchCalQuote(true);
      else redrawCalendar();
      return;
    }
    if (t.dataset.calclear) {
      CAL_STAY.checkin = null; CAL_STAY.checkout = null; CAL_STAY.msg = '';
      fetchCalQuote(true);
      return;
    }
    if (t.dataset.calcycle) {
      const hc = B && B.hospitable_calendar;
      CAL_CYCLE = t.dataset.calcycle;
      const cyc = hc && hc.cycles && hc.cycles[CAL_CYCLE];
      CAL_OFFSET = cyc ? (cyc.default_offset ?? 0) : 0;
      const sec = $('#calendar');
      if (sec) sec.outerHTML = P.calendar();
      else render();
      return;
    }
    if (t.dataset.calnav !== undefined) {
      const hc = B && B.hospitable_calendar;
      const key = CAL_CYCLE || (hc && hc.default_cycle);
      const cyc = hc && hc.cycles && key ? hc.cycles[key] : null;
      const total = cyc && cyc.months ? cyc.months.length : 12;
      const maxOff = Math.max(0, total - 3);
      if (t.dataset.calnav === 'reset') {
        CAL_OFFSET = cyc ? (cyc.default_offset ?? 0) : 0;
      } else {
        const step = Number(t.dataset.calnav);
        const cur = CAL_OFFSET == null ? (cyc ? (cyc.default_offset ?? 0) : 0) : CAL_OFFSET;
        CAL_OFFSET = Math.max(0, Math.min(maxOff, cur + step));
      }
      const sec = $('#calendar');
      if (sec) sec.outerHTML = P.calendar();
      else render();
      return;
    }
    if (t.dataset.mkmode) {
      MK_MODE = t.dataset.mkmode;
      const mSec = $('#market');
      if (mSec) { mSec.outerHTML = P.market(); _spySecs = null; const fresh = $('#market'); if (fresh) widths(fresh); }
      else render();
      return;
    }
    if (t.id === 'refreshBtn') {
      t.disabled = true; t.textContent = 'Refreshing…';
      await api('/api/refresh', { method: 'POST', body: JSON.stringify({ feed: 'all' }) });
      await load();
      t.textContent = 'Refresh page'; t.disabled = false;
    } else if (t.dataset.idea) {
      await api(`/api/ideas/${t.dataset.idea}`, { method: 'POST', body: JSON.stringify({ status: t.dataset.s }) });
      await load();
    }
  } catch (er) {
    if (t.id === 'refreshBtn') { t.textContent = 'Refresh page'; t.disabled = false; }
    if (er.message !== 'login') console.error(er.message);
  }
});
document.addEventListener('pointerdown', (e) => {
  const dayEl = e.target && e.target.closest && e.target.closest('[data-calday]');
  if (dayEl) speculateCalCheckout(dayEl.dataset.calday);
}, { passive: true });
document.addEventListener('pointerover', (e) => {
  clearTimeout(CAL_HOVER_TIMER);
  if (!CAL_STAY.checkin || CAL_STAY.checkout) return;
  const dayEl = e.target && e.target.closest && e.target.closest('[data-calday]');
  if (dayEl && dayEl.dataset.calday > CAL_STAY.checkin) {
    const ds = dayEl.dataset.calday;
    CAL_HOVER_TIMER = setTimeout(() => speculateCalCheckout(ds), 140);
  }
}, { passive: true });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const dayEl = e.target && e.target.closest && e.target.closest('[data-calday]');
  if (!dayEl) return;
  e.preventDefault();
  pickCalDay(dayEl.dataset.calday);
});
document.addEventListener('submit', async (e) => {
  if (e.target.id === 'addidea') { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); await api('/api/ideas', { method: 'POST', body: JSON.stringify(f) }); await load(); }
});
function spy() {
  if (!_spySecs) _spySecs = SECS.map(([id]) => [id, document.getElementById(id)]).filter((x) => x[1]);
  if (!_spyLinks) _spyLinks = [...document.querySelectorAll('#nav a')];
  let cur = SECS[0][0];
  for (const [id, el] of _spySecs) { if (el.getBoundingClientRect().top < 120) cur = id; }
  for (const a of _spyLinks) a.classList.toggle('on', a.dataset.s === cur);
}
document.addEventListener('scroll', () => {
  if (_spyRaf) return;
  _spyRaf = requestAnimationFrame(() => { _spyRaf = 0; spy(); });
}, { passive: true });

$('#nav').innerHTML = navHtml();
load(); setInterval(() => { const a = document.activeElement; if (document.visibilityState === 'visible' && !(a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName))) load(); }, 5 * 60e3);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
