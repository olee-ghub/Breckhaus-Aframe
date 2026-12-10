// Breckhaus owner dashboard: full-width cockpit layout, zero dead margins, live API feeds.
// Order: 1 Today · 2 This year, 3-yr pace & strategy · 3 Market (10 comps + PriceLabs) · 4 Weather, Traffic (I-70 & 285) & Demand · 5 Ideas.
const SECS = [
  ['top', 'Today'],
  ['year', 'Pace & Strategy'],
  ['market', 'Market (10 Comps)'],
  ['outlook', 'Weather · I-70/285 · Demand'],
  ['ideas', 'Ideas'],
];
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const L = (l) => `<span class="tag t-${esc(String(l).split(' ')[0])}">${esc(l)}</span>`;
const NY = () => '<span class="tag t-NEEDS">NEEDS YES</span>';
const usd = (n) => (n == null ? '—' : `$${Math.round(n).toLocaleString()}`);
const pct = (n) => (n == null ? '—' : `${Math.round(n)}%`);
const sgn = (n) => (n > 0 ? '+' : n < 0 ? '−' : '');
const dlt = (a, b) => { if (!b) return ''; const d = Math.round(100 * a / b - 100); return `<span class="${d >= 0 ? 'g' : 'r'}">${d >= 0 ? '▲' : '▼'} ${Math.abs(d)}%</span>`; };
const mt = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toLocaleString('en-US', { timeZone: 'America/Denver', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' MT' : String(iso || ''); };
const md = (s) => { const m = /^\d{4}-(\d\d)-(\d\d)/.exec(s || ''); return m ? `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[1] - 1]} ${+m[2]}` : ''; };
const numK = (n) => (n == null ? '—' : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(n));
let B = null;

async function api(path, opts) {
  const r = await fetch(path, { credentials: 'same-origin', ...opts, headers: { 'content-type': 'application/json', ...(opts && opts.headers) } });
  if (r.status === 401) { location.href = '/login'; throw new Error('login'); }
  const j = await r.json(); if (!r.ok) throw new Error(j.error || 'error'); return j;
}
const widths = () => document.querySelectorAll('[data-w]').forEach((el) => { el.style.width = Math.max(0, Math.min(100, +el.dataset.w)) + '%'; });
const navHtml = () => SECS.map(([id, t]) => `<a href="#${id}" data-s="${id}">${t}</a>`).join('') + '<button id="refreshBtn" class="navbtn" type="button">Refresh live</button>';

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

const flagRow = (f) => `<li class="fli ${esc(f.sev)}"><span class="fdot"></span><div class="ft"><b>${esc(f.title)}</b>${f.why ? `<span class="lab"> · ${esc(f.why)}</span>` : ''}</div></li>`;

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
  return `<div class="card" id="plfeed"><h3>Open-night list vs nearby 3BR / 4BR ${L('REAL')} <span class="lab">${esc(f.source || 'PriceLabs')} · as of ${esc(mt(f.as_of))} · ${nights.length} nights</span></h3>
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
  const tr = dem.trends, wk = dem.wiki, tn = dem.tunnel;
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

  return `<div class="card"><h3>Breckenridge Demand Signals ${L('REAL')}</h3>${trendsHtml}${wikiHtml}${tunnelHtml}
    <div class="note">SerpAPI Google Trends (24h cache) + keyless Wikimedia Ski Resort views + keyless CDOT Eisenhower Tunnel monthly vehicle volume.</div></div>`;
}

const P = {
  header() {
    const s = B.sources, ds = s.daily_sync;
    $('#tname').textContent = B.tenant.name;
    $('#asof').innerHTML = `<span>Loaded ${mt(new Date().toISOString())}</span>
      <span>Hospitable ${L(s.hospitable.label)} ${esc(s.hospitable.synced && /^\d{4}-/.test(s.hospitable.synced) ? mt(s.hospitable.synced) : String(s.hospitable.synced || ''))}</span>
      <span>PriceLabs ${L(s.pricelabs ? s.pricelabs.label : 'EXAMPLE')} ${s.pricelabs ? esc(mt(s.pricelabs.as_of)) : ''}</span>
      <span>Traffic ${s.traffic ? L(s.traffic.cotrip_live ? 'REAL' : 'SNAPSHOT') : L('EXAMPLE')} ${s.traffic ? esc((s.traffic.sources || []).join(' + ')) : ''}</span>
      <span>Trends ${s.serpapi ? L('REAL') : L('EXAMPLE')}</span>
      <span>Weather ${L(s.weather.label)}</span>
      <span>Daily sync ${ds ? (ds.stale ? `<b class="r">STALE (${esc(ds.date)})</b>` : `<b class="g">${esc(ds.date)}</b>`) : '<b class="r">not run</b>'}</span>`;
  },

  // 1. Today — 3-column widescreen cockpit
  top() {
    const open = B.flags || [];
    const alerts = open.filter((x) => x.kind === 'pace' || x.kind === 'rate_drop'), mv = (B.moves || []).slice(0, 5);
    return `<section id="top"><h2>Today ${B.suggestion ? `<span class="lab">${esc(md(B.suggestion.day))}</span>` : ''}</h2>
      <div class="grid cols3top">
        <div class="card"><h3>Daily note ${L('BOT')}</h3>${B.suggestion ? `<div class="bignote">${esc(B.suggestion.text)}</div>` : '<div class="lab">No note yet.</div>'}
          <div class="chips">${alerts.length ? alerts.slice(0, 6).map((a) => `<span class="chip ${esc(a.sev)}">${esc(a.title)}</span>`).join('') : '<span class="chip ok">No alerts</span>'}</div></div>
        <div class="card"><h3>Today's moves ${NY()}</h3>
          ${mv.length ? `<ol class="moves">${mv.map((m) => `<li>${esc(m.title)}<div class="why"><span class="num">${esc(m.number)}</span></div></li>`).join('')}</ol>` : '<div class="lab">No moves today: nothing triggered a rule.</div>'}
          <div class="note">Display only. Nothing changes in prices or listings automatically.</div></div>
        <div class="card"><h3>Alerts &amp; flags · ${open.length}</h3>${open.length ? `<ul class="flist">${open.map(flagRow).join('')}</ul>` : '<div class="lab">No active alerts.</div>'}
          <div class="note">Read-only alerts (PriceLabs + snapshot diffs). Make any rate or min-stay changes directly in PriceLabs.</div></div>
      </div></section>`;
  },

  // 2. This year + 3-Year Booking Pace & Lead-Time Curve + Strategy (all side-by-side)
  year() {
    const S = B.stats, dp = B.sources.daily_sync && !B.sources.daily_sync.stale ? B.sources.daily_sync.pace : null, p = B.pl, p3 = B.pace_3yr;
    const col = (title, k, vs) => `<div class="card kcard"><h3>${title}</h3><div class="kpi">${usd(S[k].revenue)}${vs ? `<small>${dlt(S[k].revenue, S[vs].revenue)}</small>` : ''}</div>
      <div class="kmeta"><span>Occ <b>${pct(S[k].occupancy)}</b></span><span>ADR <b>${usd(S[k].adr)}</b></span><span>RevPAR <b>${usd(S[k].revpar)}</b></span><span>Nights <b>${S[k].nights}</b></span></div></div>`;
    const tile = (w) => {
      const w3 = p3 && p3.windows ? p3.windows.find((x) => x.window === w) : null;
      const [y0, y1, y2] = p3 ? p3.years : [2024, 2025, 2026];
      const c = dp && dp[w] ? dp[w].cur_pct : (w3 && w3.by_year[y2] != null ? w3.by_year[y2] : p ? p.occ[w] : null);
      const ly = dp && dp[w] ? dp[w].ly_pct : (w3 && w3.by_year[y1] != null ? w3.by_year[y1] : p ? p.stly[w] : null);
      const y2ago = w3 ? w3.by_year[y0] : null;
      const gap = c != null && ly != null ? Math.round(c - ly) : null;
      return `<div class="p"><span>Next ${w} nights booked</span><b class="${gap != null && gap < -2 ? 'r' : gap != null && gap > 2 ? 'g' : ''}">${pct(c)}</b>
        <div class="bar"><i class="ly" data-w="${ly || 0}"></i><i class="me" data-w="${c || 0}"></i></div>
        <span>${ly != null ? `${y1}: ${pct(ly)}` : ''}${y2ago != null ? ` · ${y0}: ${pct(y2ago)}` : ''}${gap != null ? ` · <b class="${gap < 0 ? 'r' : 'g'}">${sgn(gap)}${Math.abs(gap)} pts</b>` : ''}</span></div>`;
    };
    const leadsHtml = (() => {
      if (!p3 || !p3.leads) return '';
      const yrs = p3.years;
      const curYr = yrs[yrs.length - 1];
      const pills = `<div class="ldkpis">${yrs.map((y) => {
        const s = p3.leads[y] || {};
        return `<div class="ldkpi${y === curYr ? ' cur' : ''}"><span>${y}</span><b>${s.median_days != null ? `${s.median_days}d` : '—'}</b><em>${s.avg_days != null ? `avg ${s.avg_days}d` : 'no data'} · ${s.stays || 0} stays</em></div>`;
      }).join('')}</div>`;
      const head = `<tr><th>Window</th>${yrs.map((y) => `<th${y === curYr ? ' class="cur"' : ''}>${y}</th>`).join('')}</tr>`;
      const bRows = (p3.lead_buckets || []).map((bk) => `<tr><td>${esc(bk)}</td>${yrs.map((y) => {
        const d = p3.leads[y] && p3.leads[y].dist[bk];
        const pv = d ? d.pct : 0;
        return `<td${y === curYr ? ' class="cur"' : ''}><div class="ldv"><b>${d ? `${pv}%` : '—'}</b><span>(${d ? d.count : 0})</span></div><div class="ldbar"><i data-w="${pv}"></i></div></td>`;
      }).join('')}</tr>`).join('');
      return `${pills}<table class="ldtbl"><thead>${head}</thead><tbody>${bRows}</tbody></table>`;
    })();
    const bi = (B.borrowed || []).slice(0, 2), st = B.strategy || [];
    return `<section id="year"><h2>This year, 3-Year Pace &amp; Strategy ${L(B.sources.hospitable.label)}</h2>
      <div class="grid cols4">${col('This year to date', 'ytd', 'ly_ytd')}${col('Same dates last year', 'ly_ytd')}${S.best_year ? col(`Best Year · ${S.best_year.year}${S.best_year.partial ? ' (YTD)' : ''}`, 'best_year') : ''}${col(`All time · since ${esc(String(B.tenant.listing_start || '').slice(0, 4))}`, 'all_time')}</div>
      <div class="grid cols3wide">
        <div class="card"><h3>3-Year Booking Pace (2024 vs 2025 vs 2026) ${L('REAL')}</h3>
          <div class="pace">${tile(30)}${tile(60)}${tile(90)}</div>
          ${pace3YrChart(p3)}
          <div class="note">Monthly occupancy booked by this exact day of year across 2024, 2025, and 2026 (Hospitable paid stays).</div>
        </div>
        <div class="card"><h3>3-Year Booking Lead-Time Curve ${L('REAL')}</h3>
          ${leadsHtml}
          <div class="note">Days between booking date and check-in across all 2024–2026 paid guest stays.</div>
        </div>
        <div class="card" id="strategy"><h3>Strategy ${NY()}</h3>
          <ul class="bul">${st.map((b) => `<li><div class="k">${esc(b.k)}<em>${esc(b.num)}</em></div><div class="t">${esc(b.text)}</div></li>`).join('') || '<li><div class="t lab">No data-driven bullets today.</div></li>'}</ul>
          ${bi.length ? `<div class="borrow">${bi.map((x) => `<div><b>Borrowed ·</b> ${esc(x.idea)} <span class="lab">(${esc(x.borrowed_from)})</span>: ${esc(x.how)}</div>`).join('')}</div>` : ''}
        </div>
      </div></section>`;
  },

  // 3. Market comparison — full width 10 apples-to-apples comps + PriceLabs percentiles
  market() {
    const rows = B.market_table || [], me = rows[0], rp = B.rp, mk = B.market, excl = B.excluded_comps || [];
    const money = (n) => (n == null ? '—' : usd(n));
    const chg = (r) => {
      if (r.change != null) return `<span class="${r.change >= 0 ? 'g' : 'r'}">${sgn(r.change)}$${Math.abs(r.change)} (${sgn(r.change_pct)}${Math.abs(r.change_pct ?? 0)}%)</span>`;
      if (r.booked30_change != null) {
        const c = r.booked30_change;
        return `<span class="${c > 0 ? 'g' : c < 0 ? 'r' : 'lab'}">${c > 0 ? '+' : c < 0 ? '−' : ''}${Math.abs(c)} nt${Math.abs(c) === 1 ? '' : 's'}</span><span class="lab">30d pace</span>`;
      }
      return '—';
    };
    const apifyRan = Boolean(B.sources.apify && B.sources.apify.as_of && !B.sources.apify.pending);
    const refRowHtml = (() => {
      const nights = B.market_percentiles && B.market_percentiles.nights;
      if (!nights || !nights.length || !me) return '';
      const avgOf = (arr, fn) => { const vs = arr.map(fn).filter((x) => Number.isFinite(x)); return vs.length ? Math.round(vs.reduce((a, b) => a + b, 0) / vs.length) : null; };
      const wkNights = nights.slice(0, 3);
      const n30 = nights.slice(0, 30), n60 = nights.slice(0, 60);
      const wkMed = avgOf(wkNights, (n) => n.market && n.market['3BR'] && n.market['3BR'].median);
      const wkP75 = avgOf(wkNights, (n) => n.market && n.market['3BR'] && n.market['3BR'].p75);
      const avg30Med = avgOf(n30, (n) => n.market && n.market['3BR'] && n.market['3BR'].median);
      const avg30P75 = avgOf(n30, (n) => n.market && n.market['3BR'] && n.market['3BR'].p75);
      const avg60Med = avgOf(n60, (n) => n.market && n.market['3BR'] && n.market['3BR'].median);
      const avg60P75 = avgOf(n60, (n) => n.market && n.market['3BR'] && n.market['3BR'].p75);
      const nList = nights[0] && nights[0].market && nights[0].market['3BR'] && nights[0].market['3BR'].n;
      const mktOcc30 = B.pl && B.pl.mkt && B.pl.mkt[30] != null ? Math.round(B.pl.mkt[30]) : null;
      const mktBk30 = mktOcc30 != null ? Math.round(mktOcc30 * 30 / 100) : null;
      const diff = wkMed != null && me.weekend ? wkMed - me.weekend : null;
      const diffPct = diff != null && me.weekend ? Math.round(100 * diff / me.weekend) : null;
      const dd = diff == null ? '—' : `<span class="${diff >= 0 ? 'g' : 'r'}">${sgn(diff)}$${Math.abs(diff)}</span>`;
      const dp = diffPct == null ? '—' : `<span class="${diffPct >= 0 ? 'g' : 'r'}">${sgn(diffPct)}${Math.abs(diffPct)}%</span>`;
      return `<tr class="refrow"><td><div class="nm"><span>Breck 3BR Market Reference ${L('REAL')}<small class="specs">PriceLabs · ${nList || 184} nearby 3BR listings (Median / Top 25%)</small></span></div></td><td>Breckenridge</td><td>${money(wkMed)}${wkP75 ? `<span class="lab">Top 25%: ${money(wkP75)}</span>` : ''}</td><td>${money(avg30Med)}${avg30P75 ? `<span class="lab">Top 25%: ${money(avg30P75)}</span>` : ''}</td><td>${money(avg60Med)}${avg60P75 ? `<span class="lab">Top 25%: ${money(avg60P75)}</span>` : ''}</td><td><span class="lab">benchmark</span></td><td>${dd}<span class="lab">vs median</span></td><td>${dp}</td><td>${mktBk30 != null ? `${mktBk30} / 30<span class="lab">${mktOcc30}% mkt occ</span>` : '—'}</td></tr>`;
    })();
    const line = (r) => {
      if (r.kind === 'me') return `<tr class="me"><td><div class="nm"><span>${esc(r.name)}<small class="specs">3BR · 3BA · sleeps 8 · A-Frame</small></span>${spark(r.spark, 'Breckhaus next 60 nights')}</div></td><td>${esc(r.area)}</td><td>${money(r.weekend)}<span class="lab">${esc(r.weekend_label)}${r.weekend_booked ? ' · booked' : ''}</span></td><td>${money(r.avg30)}</td><td>${money(r.avg60)}</td><td>${chg(r)}</td><td>—</td><td>—</td><td>${r.booked30} / 30<span class="lab">${Math.round(100 * r.booked30 / 30)}% occ</span></td></tr>`;
      if (r.kind === 'placeholder') return `<tr class="ph"><td>${esc(r.name)}</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td></tr>`;
      const nm = r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.name)}</a>` : esc(r.name);
      const specs = `${r.beds || 3}BR · ${r.baths || 3}BA · sleeps ${r.sleeps || 8}`;
      const dd = r.diff == null ? '—' : `<span class="${r.diff >= 0 ? 'g' : 'r'}">${sgn(r.diff)}$${Math.abs(Math.round(r.diff))}</span>`, dp = r.diff_pct == null ? '—' : `<span class="${r.diff_pct >= 0 ? 'g' : 'r'}">${sgn(r.diff_pct)}${Math.abs(Math.round(r.diff_pct))}%</span>`;
      const wkCell = r.pending ? `<span class="lab">${apifyRan ? 'Booked on dates checked' : 'Pending first pull'}</span>` : `${money(r.weekend)}${r.weekend_booked && r.weekend_as_of ? `<span class="lab">booked · last ${esc(md(r.weekend_as_of))}</span>` : ''}`;
      const sparkLabel = r.spark_kind === 'booked30' ? `${r.name} 30d booked trend` : r.spark_kind === 'weekend' ? `${r.name} weekend rate` : `${r.name} 30d avg`;
      return `<tr><td><div class="nm"><span>${nm}<small class="specs">${esc(specs)}</small></span>${spark(r.spark, sparkLabel)}</div></td><td>${esc(r.area || '—')}</td><td>${wkCell}</td><td>${money(r.avg30)}${r.stale ? `<span class="lab">as of ${esc(md(r.as_of))}</span>` : ''}</td><td>${money(r.avg60)}</td><td>${chg(r)}</td><td>${dd}${r.diff_as_of ? `<span class="lab">last ${esc(md(r.diff_as_of))}</span>` : ''}</td><td>${dp}</td><td>${r.booked30 == null ? '—' : `${r.booked30} / 30<span class="lab">${r.occ30_pct ?? Math.round(100 * r.booked30 / 30)}% occ</span>`}</td></tr>`;
    };
    const mkt3 = mk ? `${mk.compset.compset_size} 3BR listings (PriceLabs)` : '3BR market';
    const exclNote = excl.length ? ` Apples-to-apples filter excluded: ${excl.map((x) => `${x.name} (townhouse)`).join(', ')}.` : '';
    return `<section id="market"><h2>Market comparison · ${rows.length - 1} Apples-to-Apples Comps ${L('REAL')}</h2>
      <div class="card"><div class="swipe">Swipe sideways for all columns →</div><div class="tw"><table class="mk"><thead><tr><th>Property (3BR A-Frame / Cabin / Chalet)</th><th>Area</th><th>This weekend</th><th>30-day avg</th><th>60-day avg</th><th>7d change</th><th>$ diff vs Breckhaus</th><th>% diff</th><th>Booked next 30</th></tr></thead>
      <tbody>${rows.length ? line(rows[0]) + refRowHtml + rows.slice(1).map(line).join('') : ''}</tbody></table></div>
      <div class="note">Detached Breckenridge / Blue River 3BR A-frames, cabins, and chalets sleeping 8–10 (no condos or townhomes).${esc(exclNote)} When a comp is already booked this weekend (${me && me.weekend_label ? esc(me.weekend_label) : 'Fri–Sat'}), “This weekend” and “$ / % diff” show its last observed weekend rate with date, and “7d change” shows booking pace. Live Apify pulls update nightly rates automatically.</div>
      ${rp ? `<div class="sumline"><b>Market (${esc(mkt3)} ${L('SNAPSHOT')} ${esc(md(B.sources.revenue_pulse.as_of))}):</b> 3BR ADR ${usd(rp.adr.mkt3)}, occ ${rp.occ.mkt3}%, booked 60d ${rp.booked60.mkt}% · 4BR ADR ${usd(rp.adr.mkt4)}, occ ${rp.occ.mkt4}% · Breckhaus ADR ${usd(rp.adr.me)}, occ ${rp.occ.me}%, booked 60d ${rp.booked60.me}%. <b>Sauna:</b> ${esc(rp.sauna)} core comps have one${(B.tenant.amenities || []).includes('sauna') ? ', you do' : ''}.</div>` : ''}</div>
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
          return `<div class="wd"><b>${dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })} <span class="lab">${d.date.slice(5).replace('-', '/')}</span></b><div class="sky">${esc(d.sky || '—')}</div><div class="t">${d.hi ?? '—'}° <span class="lo">/ ${d.lo ?? '—'}°</span></div><div class="${wetCls}">${esc(precipLabel(d))}</div><div class="wn">${esc(windLabel(d))}</div></div>`;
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
        ${cats.map((c) => `<div class="card"><h3>${c}</h3>${B.ideas.filter((i) => i.category === c).map((i) => `<div class="fl"><div class="ft"><b>${esc(i.title)}</b><div class="lab">Impact ${i.impact} · Effort ${i.effort} · ${esc(i.author)}</div></div>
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
function render() {
  if (!B) return; const ui = saveUI();
  P.header();
  $('#main').innerHTML = ['top', 'year', 'market', 'outlook', 'ideas'].map((id) => P[id]()).join('');
  widths(); restoreUI(ui);
}
async function load() {
  try { B = await api('/api/bundle'); } catch (e) { if (e.message !== 'login') $('#main').innerHTML = `<div class="card err">Could not load: ${esc(e.message)}</div>`; return; }
  render();
}

document.addEventListener('click', async (e) => {
  const t = e.target.closest('button'); if (!t) return;
  try {
    if (t.id === 'refreshBtn') {
      t.disabled = true; t.textContent = 'Refreshing…';
      await api('/api/refresh', { method: 'POST', body: JSON.stringify({ feed: 'all' }) });
      await load();
      t.textContent = 'Refresh live'; t.disabled = false;
    } else if (t.dataset.idea) {
      await api(`/api/ideas/${t.dataset.idea}`, { method: 'POST', body: JSON.stringify({ status: t.dataset.s }) });
      await load();
    }
  } catch (er) {
    if (t.id === 'refreshBtn') { t.textContent = 'Refresh live'; t.disabled = false; }
    if (er.message !== 'login') console.error(er.message);
  }
});
document.addEventListener('submit', async (e) => {
  if (e.target.id === 'addidea') { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); await api('/api/ideas', { method: 'POST', body: JSON.stringify(f) }); await load(); }
});
function spy() { let cur = SECS[0][0]; for (const [id] of SECS) { const el = document.getElementById(id); if (el && el.getBoundingClientRect().top < 120) cur = id; } document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.s === cur)); }
document.addEventListener('scroll', spy, { passive: true });

$('#nav').innerHTML = navHtml();
load(); setInterval(() => { const a = document.activeElement; if (document.visibilityState === 'visible' && !(a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName))) load(); }, 5 * 60e3);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
