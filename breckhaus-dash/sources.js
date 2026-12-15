// Upstream readers. READ-ONLY external feeds. Mock mode makes zero external calls.
const UA = 'BreckhausApp/0.2 (private owner dashboard; contact via owner)';
const BRECK = { lat: 39.4817, lon: -106.0384 }; // Breckenridge town center (public coordinates, not the property)

async function getJSON(url, headers = {}, timeoutMs = 8000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { method: 'GET', headers: { Accept: 'application/json', 'User-Agent': UA, ...headers }, signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

async function getText(url, headers = {}, timeoutMs = 10000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { method: 'GET', headers: { 'User-Agent': UA, ...headers }, signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.text();
  } finally {
    clearTimeout(t);
  }
}

async function postJSON(url, body, headers = {}, timeoutMs = 15000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': UA, ...headers },
      body: JSON.stringify(body),
      signal: ctl.signal,
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

export function mockWeather(today) {
  const time = [], mx = [], mn = [], sn = [], rn = [], pr = [], pp = [], ws = [], wg = [], wd = [], wc = [];
  const base = Date.parse(today + 'T00:00:00Z');
  for (let i = 0; i < 10; i++) {
    time.push(new Date(base + i * 864e5).toISOString().slice(0, 10));
    mx.push(30 + (i % 4) * 3);
    mn.push(10 + (i % 3) * 2);
    const snow = i % 3 === 0 ? 2.5 : 0;
    const rain = i % 5 === 2 ? 0.15 : 0;
    sn.push(snow);
    rn.push(rain);
    pr.push(Math.round((rain + snow * 0.1) * 100) / 100);
    pp.push(snow > 0 ? 70 : rain > 0 ? 45 : 15);
    ws.push(8 + (i % 4) * 4);
    wg.push(16 + (i % 4) * 6);
    wd.push(270);
    wc.push(snow > 0 ? 73 : rain > 0 ? 61 : i % 2 === 0 ? 1 : 2);
  }
  return {
    om: {
      current: { temperature_2m: 26, snow_depth: 0.5, wind_speed_10m: 8, weather_code: 1 },
      daily: {
        time,
        temperature_2m_max: mx,
        temperature_2m_min: mn,
        snowfall_sum: sn,
        rain_sum: rn,
        precipitation_sum: pr,
        precipitation_probability_max: pp,
        wind_speed_10m_max: ws,
        wind_gusts_10m_max: wg,
        wind_direction_10m_dominant: wd,
        weather_code: wc,
      },
    },
    nws: [],
    alerts: [],
    label: 'EXAMPLE',
    sources: ['mock'],
  };
}

export async function fetchWeather() {
  const dailyFields = [
    'temperature_2m_max',
    'temperature_2m_min',
    'precipitation_sum',
    'rain_sum',
    'snowfall_sum',
    'precipitation_probability_max',
    'wind_speed_10m_max',
    'wind_gusts_10m_max',
    'wind_direction_10m_dominant',
    'weather_code',
  ].join(',');
  const om = getJSON(
    `https://api.open-meteo.com/v1/forecast?latitude=${BRECK.lat}&longitude=${BRECK.lon}&current=temperature_2m,snow_depth,wind_speed_10m,weather_code&daily=${dailyFields}&timezone=America%2FDenver&forecast_days=10&temperature_unit=fahrenheit&precipitation_unit=inch&wind_speed_unit=mph`,
  );
  const nws = getJSON(`https://api.weather.gov/points/${BRECK.lat},${BRECK.lon}`)
    .then((p) => getJSON(p.properties.forecast))
    .then((f) => f.properties.periods);
  const alerts = getJSON(`https://api.weather.gov/alerts/active?point=${BRECK.lat},${BRECK.lon}`)
    .then((d) => (d.features || []).slice(0, 5).map((f) => ({
      event: f.properties?.event || 'Weather alert',
      severity: f.properties?.severity || '',
      headline: f.properties?.headline || '',
      expires: f.properties?.expires || null,
    })));
  const [a, b, c] = await Promise.allSettled([om, nws, alerts]);
  const sources = [];
  if (a.status === 'fulfilled') sources.push('Open-Meteo');
  if (b.status === 'fulfilled') sources.push('NWS');
  if (!sources.length) throw new Error('weather unavailable');
  return {
    om: a.status === 'fulfilled' ? a.value : null,
    nws: b.status === 'fulfilled' ? b.value : [],
    alerts: c.status === 'fulfilled' ? c.value : [],
    label: 'REAL',
    sources,
  };
}

// Hospitable: GET /v2/reservations only. Strips guest names, codes, notes, messages.
export async function fetchHospitableReservations(token, propertyId) {
  const rows = [];
  for (let page = 1; page <= 20; page++) {
    const u = `https://public.api.hospitable.com/v2/reservations?properties%5B%5D=${encodeURIComponent(propertyId)}&start_date=2023-01-01&end_date=2028-12-31&per_page=100&page=${page}&include=financials`;
    const d = await getJSON(u, { Authorization: `Bearer ${token}` }, 10000);
    for (const r of d.data || []) {
      const h = (r.financials && r.financials.host) || {};
      rows.push({
        rid: await shortHash(r.id),
        platform: r.platform,
        booked: r.booking_date ? r.booking_date.slice(0, 10) : null,
        arrive: (r.arrival_date || '').slice(0, 10),
        depart: (r.departure_date || '').slice(0, 10),
        nights: r.nights,
        revenue_cents: (h.revenue && h.revenue.amount) || 0,
        status: r.status,
        owner_stay: r.owner_stay ? 1 : 0,
      });
    }
    if (!d.meta || page >= d.meta.last_page) break;
  }
  return rows;
}

function fmtUsdCents(cents) {
  const n = Math.round(Number(cents));
  if (!Number.isFinite(n)) return null;
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  return `${sign}$${String(dollars).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${rem < 10 ? '0' : ''}${rem}`;
}

// Hospitable Guest Booking Calendar: exact checkout nightly prices, min_stay, check-in/check-out rules.
export async function fetchHospitableGuestCalendar(propertyId, startDate, endDate) {
  const DAY = 864e5;
  const sMs = Date.parse(`${startDate}T00:00:00Z`), eMs = Date.parse(`${endDate}T00:00:00Z`);
  const chunks = [];
  if (Number.isFinite(sMs) && Number.isFinite(eMs) && eMs >= sMs) {
    let cur = sMs;
    while (cur <= eMs) {
      const to = Math.min(eMs, cur + 179 * DAY);
      chunks.push([new Date(cur).toISOString().slice(0, 10), new Date(to).toISOString().slice(0, 10)]);
      cur = to + DAY;
    }
  } else {
    chunks.push([startDate, endDate]);
  }
  const results = await Promise.all(chunks.map(([a, b]) => {
    const u = `https://api.hospitable.com/bookings/api/widget/properties/${encodeURIComponent(propertyId)}/calendar?start_date=${encodeURIComponent(a)}&end_date=${encodeURIComponent(b)}`;
    return getJSON(u, {}, 12000);
  }));
  const byDate = new Map();
  for (const raw of results) {
    if (!raw || typeof raw !== 'object') continue;
    for (const [k, d] of Object.entries(raw)) {
      if (!/^\d{4}-\d{2}-\d{2}T00:00$/.test(k) || !d || typeof d !== 'object') continue;
      const date = k.slice(0, 10);
      const available = d.available === true;
      const cents = (typeof d.price === 'number' && Number.isFinite(d.price) && d.price >= 0) ? Math.round(d.price * 100) : null;
      const minStay = (typeof d.min_stay === 'number' && Number.isFinite(d.min_stay) && d.min_stay > 0) ? Math.round(d.min_stay) : null;
      byDate.set(date, {
        date,
        available,
        min_stay: minStay,
        closed_checkin: d.checkin !== true,
        closed_checkout: d.checkout !== true,
        price_cents: available && cents != null ? cents : null,
        price_formatted: available && cents != null ? fmtUsdCents(cents) : null,
      });
    }
  }
  return byDate;
}

// Hospitable Live Checkout Quote (no cache; exact checkout authority for subtotal, fees, discounts, taxes, total, deposit).
export async function fetchHospitableLiveQuote({ checkin, checkout, adults, children, listingId = '1419246' }) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 9000);
  try {
    const r = await fetch(`https://api.hospitable.com/bookings/api/properties/${encodeURIComponent(listingId)}/quote`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'user-agent': 'breckhaus-dash/1.0',
      },
      body: JSON.stringify({
        checkin,
        checkout,
        num_guests: { adults, children, infants: 0 },
        pets: 0,
      }),
      signal: ac.signal,
    });
    const text = await r.text();
    let body = null;
    try { body = JSON.parse(text); } catch {}
    return { ok: r.ok, status: r.status, body };
  } finally {
    clearTimeout(t);
  }
}

// Hospitable Calendar: combines Guest Booking Calendar (exact checkout nightly prices, min_stay, checkin/checkout)
// with Management API calendar (availability/blocked/window/reservation reasons ONLY — NEVER used for guest prices).
export async function fetchHospitableCalendar(token, propertyId, startDate, endDate) {
  const DAY = 864e5;
  const sMs = Date.parse(`${startDate}T00:00:00Z`), eMs = Date.parse(`${endDate}T00:00:00Z`);
  const chunks = [];
  if (Number.isFinite(sMs) && Number.isFinite(eMs) && eMs >= sMs) {
    let cur = sMs;
    while (cur <= eMs) {
      const to = Math.min(eMs, cur + 179 * DAY);
      chunks.push([new Date(cur).toISOString().slice(0, 10), new Date(to).toISOString().slice(0, 10)]);
      cur = to + DAY;
    }
  } else {
    chunks.push([startDate, endDate]);
  }

  // Only query guest booking calendar from today onward (it serves future bookable dates).
  const todayUtc = new Date().toISOString().slice(0, 10);
  const guestStart = startDate > todayUtc ? startDate : todayUtc;
  const [mgmtRes, guestRes] = await Promise.allSettled([
    Promise.all(chunks.map(([a, b]) => {
      const u = `https://public.api.hospitable.com/v2/properties/${encodeURIComponent(propertyId)}/calendar?start_date=${encodeURIComponent(a)}&end_date=${encodeURIComponent(b)}`;
      return getJSON(u, { Authorization: `Bearer ${token}` }, 12000);
    })),
    guestStart <= endDate ? fetchHospitableGuestCalendar(propertyId, guestStart, endDate) : Promise.resolve(new Map()),
  ]);

  const mgmtResults = mgmtRes.status === 'fulfilled' ? mgmtRes.value : [];
  const guestByDate = guestRes.status === 'fulfilled' ? guestRes.value : new Map();

  const byDate = new Map();
  for (const d of mgmtResults) {
    const rawDays = (d && d.data && Array.isArray(d.data.days))
      ? d.data.days
      : Array.isArray(d && d.days)
        ? d.days
        : Array.isArray(d && d.data)
          ? d.data
          : [];
    for (const item of rawDays) {
      const date = String(item.date || item.day || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const st = item.status && typeof item.status === 'object' ? item.status : {};
      const available = typeof st.available === 'boolean'
        ? st.available
        : (typeof item.available === 'boolean' ? item.available : null);
      const reason = String(st.reason || item.reason || (available === true ? 'AVAILABLE' : available === false ? 'BLOCKED' : '')).toUpperCase();
      const sourceType = st.source_type ? String(st.source_type).toUpperCase() : null;
      const minStay = Number.isFinite(Number(item.min_stay)) && Number(item.min_stay) > 0 ? Math.round(Number(item.min_stay)) : null;
      byDate.set(date, {
        date,
        available,
        reason,
        source_type: sourceType,
        price_cents: null,
        price_formatted: null,
        price_source: null,
        min_stay: minStay,
        closed_checkin: Boolean(item.closed_for_checkin),
        closed_checkout: Boolean(item.closed_for_checkout),
      });
    }
  }

  // Overlay exact Hospitable guest booking calendar prices & stay rules (the sole price authority).
  for (const [date, g] of guestByDate.entries()) {
    const prev = byDate.get(date);
    byDate.set(date, {
      date,
      available: g.available,
      reason: prev ? prev.reason : (g.available ? 'AVAILABLE' : 'UNAVAILABLE'),
      source_type: prev ? prev.source_type : null,
      price_cents: g.price_cents,
      price_formatted: g.price_formatted,
      price_source: g.price_cents != null ? 'hospitable_guest_calendar' : null,
      min_stay: g.min_stay ?? (prev ? prev.min_stay : null),
      closed_checkin: g.closed_checkin,
      closed_checkout: g.closed_checkout,
    });
  }

  const days = [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  return {
    as_of: new Date().toISOString(),
    start_date: startDate,
    end_date: endDate,
    guest_calendar_synced: guestByDate.size > 0,
    guest_calendar_days: guestByDate.size,
    days,
  };
}

// PriceLabs Customer API v1 (READ-ONLY: neighborhood percentiles + listing price lookup; never modifies rates).
function unwrapSeries(series) {
  if (!Array.isArray(series)) return [];
  return series.length === 1 && Array.isArray(series[0]) ? series[0] : series;
}
function findLabelIdx(labels, re) {
  return Array.isArray(labels) ? labels.findIndex((x) => re.test(String(x || ''))) : -1;
}

export async function fetchPriceLabsLive(apiKey, listingId, pms, today) {
  const start = today;
  const end = new Date(Date.parse(today + 'T00:00:00Z') + 60 * 864e5).toISOString().slice(0, 10);
  const nbUrl = `https://api.pricelabs.co/v1/neighborhood_data?listing_id=${encodeURIComponent(listingId)}&pms=${encodeURIComponent(pms)}`;
  const [nbRes, lpRes] = await Promise.allSettled([
    getJSON(nbUrl, { 'X-API-Key': apiKey }, 12000),
    postJSON('https://api.pricelabs.co/v1/listing_prices', {
      listings: [{ id: String(listingId), pms: String(pms), dateFrom: start, dateTo: end }],
    }, { 'X-API-Key': apiKey }, 12000),
  ]);
  if (nbRes.status !== 'fulfilled') throw nbRes.reason || new Error('PriceLabs neighborhood unavailable');
  const nbRaw = nbRes.value;
  const root = nbRaw?.data?.data ?? nbRaw?.data ?? nbRaw;
  const fpp = root?.['Future Percentile Prices'];
  const occ = root?.['Future Occ/New/Canc'];
  const pricesMap = new Map();
  if (lpRes.status === 'fulfilled') {
    const arr = Array.isArray(lpRes.value) ? lpRes.value : (lpRes.value?.listings || lpRes.value?.data || []);
    const first = Array.isArray(arr) ? arr[0] : arr;
    const rows = first?.data || first?.prices || [];
    for (const r of rows) {
      const d = String(r.date || r.stay_date || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
      const price = Number(r.price ?? r.final_price ?? r.recommended_price);
      const booked = r.booking_status === 'booked' || r.booked === true || r.booked === 1 || r.unbookable === 1 ? 1 : 0;
      const minStay = Number(r.min_stay ?? r.min_nights) || null;
      const demand = r.demand_desc || r.demand || null;
      if (Number.isFinite(price) && price > 0) {
        pricesMap.set(d, { stay_date: d, price: Math.round(price), booked, min_stay: minStay, demand });
      }
    }
  }

  const nightRows = [];
  const summaryCats = {};
  for (const [catKey, label] of [['3', '3BR'], ['4', '4BR']]) {
    const cat = fpp?.Category?.[catKey];
    if (!cat || !Array.isArray(cat.X_values) || !Array.isArray(cat.Y_values)) continue;
    const labels = fpp?.Labels || [];
    const i50 = findLabelIdx(labels, /50th/i);
    const i75 = findLabelIdx(labels, /75th/i);
    const i90 = findLabelIdx(labels, /90th/i);
    const s50 = i50 >= 0 ? unwrapSeries(cat.Y_values[i50]) : [];
    const s75 = i75 >= 0 ? unwrapSeries(cat.Y_values[i75]) : [];
    const s90 = i90 >= 0 ? unwrapSeries(cat.Y_values[i90]) : [];
    const nListings = Number.isFinite(Number(cat['Listings Used'])) ? Number(cat['Listings Used']) : null;
    summaryCats[label] = { n: nListings };
    for (let i = 0; i < cat.X_values.length; i++) {
      const d = String(cat.X_values[i] || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d < start || d > end) continue;
      const lp = pricesMap.get(d);
      const med = Number.isFinite(Number(s50[i])) ? Math.round(Number(s50[i])) : null;
      const p75 = Number.isFinite(Number(s75[i])) ? Math.round(Number(s75[i])) : null;
      const p90 = Number.isFinite(Number(s90[i])) ? Math.round(Number(s90[i])) : null;
      nightRows.push({
        stay_date: d,
        bedroom_set: label,
        median: med,
        p75,
        p90,
        n: nListings,
        breckhaus_list: lp ? lp.price : null,
        breckhaus_open: lp ? (lp.booked ? 0 : 1) : 1,
      });
    }
  }

  const occPeaks = [];
  const occ3 = occ?.Category?.['3'];
  if (occ3 && Array.isArray(occ3.X_values) && Array.isArray(occ3.Y_values)) {
    const iOcc = findLabelIdx(occ?.Labels || [], /^occupancy$/i);
    const sOcc = iOcc >= 0 ? unwrapSeries(occ3.Y_values[iOcc]) : [];
    for (let i = 0; i < occ3.X_values.length; i++) {
      const d = String(occ3.X_values[i] || '').slice(0, 10);
      const v = Number(sOcc[i]);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d >= start && d <= end && Number.isFinite(v) && v >= 55) {
        occPeaks.push({ date: d, occupancy: Math.round(v) });
      }
    }
  }

  return {
    as_of: new Date().toISOString(),
    source: root?.['Neighborhood Data Source'] || 'PriceLabs API v1',
    listing_id: String(listingId),
    nightRows,
    listingPrices: [...pricesMap.values()],
    occPeaks: occPeaks.slice(0, 20),
    categories: summaryCats,
  };
}

// SerpAPI Google Trends (READ-ONLY: 1 search per 24h = 30/mo, well under 250/mo free cap).
export async function fetchGoogleTrends(apiKey) {
  const q = 'Breckenridge ski,Breckenridge cabin,Breckenridge Airbnb';
  const u = `https://serpapi.com/search.json?engine=google_trends&q=${encodeURIComponent(q)}&geo=US&date=${encodeURIComponent('today 3-m')}&data_type=TIMESERIES&api_key=${encodeURIComponent(apiKey)}`;
  const d = await getJSON(u, {}, 12000);
  const timeline = d?.interest_over_time?.timeline_data || [];
  const terms = ['Breckenridge ski', 'Breckenridge cabin', 'Breckenridge Airbnb'];
  const series = {};
  for (const t of terms) series[t] = [];
  const dates = [];
  for (const pt of timeline) {
    dates.push(pt.date || '');
    for (const v of pt.values || []) {
      if (series[v.query]) series[v.query].push(Number(v.extracted_value ?? v.value) || 0);
    }
  }
  const avg = (arr) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null);
  const summary = terms.map((term) => {
    const vals = series[term] || [];
    const cur = vals.length ? vals[vals.length - 1] : null;
    const recent = avg(vals.slice(-7));
    const prior = avg(vals.slice(-37, -7));
    const delta = recent != null && prior ? Math.round(100 * (recent - prior) / prior) : null;
    return { term, latest: cur, avg7: recent, avg30: prior, delta_pct: delta, spark: vals.slice(-30) };
  });
  return {
    as_of: new Date().toISOString(),
    source: 'SerpAPI · Google Trends (US, 90d)',
    dates: dates.slice(-30),
    summary,
  };
}

// Apify real-time Airbnb comp rate pull (nested price parser + multi-weekend fallback, cached 24h in D1).
function parseDollarNum(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  if (typeof v !== 'string') return NaN;
  const m = v.replace(/,/g, '').match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : NaN;
}

export function extractApifyNightlyPrice(it, stayNights = 2) {
  if (!it || typeof it !== 'object') return null;
  const n = Math.max(1, Number(stayNights) || 2);
  const clamp = (x) => (Number.isFinite(x) && x >= 100 && x <= 6000 ? Math.round(x) : null);

  // 1. Explicit per-night multiplication in breakdown or label (e.g. "2 nights x $563" or "$563 x 3 nights")
  const textCandidates = [
    it.price?.breakDown?.basePrice?.description,
    it.price?.breakdown?.basePrice?.description,
    it.price?.label,
    it.priceString,
    it.pricingQuote?.structuredStayDisplayPrice?.primaryLine?.accessibilityLabel,
  ].filter((x) => typeof x === 'string');
  for (const txt of textCandidates) {
    const m1 = txt.match(/\d+\s*nights?\s*[x×]\s*\$?([\d,]+(?:\.\d+)?)/i);
    if (m1) { const r = clamp(Number(m1[1].replace(/,/g, ''))); if (r) return r; }
    const m2 = txt.match(/\$([\d,]+(?:\.\d+)?)\s*[x×]\s*\d+\s*nights?/i);
    if (m2) { const r = clamp(Number(m2[1].replace(/,/g, ''))); if (r) return r; }
    const m3 = txt.match(/\$([\d,]+(?:\.\d+)?)\s*(?:per\s*night|\/\s*night|\bnight\b)/i);
    if (m3 && !/for\s+\d+\s+nights?/i.test(txt)) { const r = clamp(Number(m3[1].replace(/,/g, ''))); if (r) return r; }
    const m4 = txt.match(/\$([\d,]+(?:\.\d+)?)\s*(?:total\s*)?for\s*(\d+)\s*nights?/i);
    if (m4) { const r = clamp(Number(m4[1].replace(/,/g, '')) / Math.max(1, Number(m4[2]))); if (r) return r; }
  }

  // 2. Explicit basePrice breakdown total divided by stay nights
  const baseStr = it.price?.breakDown?.basePrice?.price ?? it.price?.breakdown?.basePrice?.price ?? it.price?.breakDown?.basePrice?.amount;
  if (baseStr != null) {
    const bv = parseDollarNum(baseStr);
    const r = clamp(bv / n);
    if (r) return r;
  }

  // 3. Direct per-night vs stay-total fields on price / pricing
  const qual = String(it.price?.qualifier || it.price?.label || it.pricing?.qualifier || '').toLowerCase();
  const mQualN = qual.match(/for\s+(\d+)\s+nights?/);
  const isTotalQual = Boolean(mQualN) || (/\btotal\b/.test(qual) && !/\bnight\b/.test(qual));
  const divBy = mQualN ? Math.max(1, Number(mQualN[1])) : (isTotalQual ? n : 1);

  const directPerNight = [
    it.pricePerNight,
    it.nightlyPrice,
    it.price?.rate,
    it.pricing?.rate?.amount,
  ];
  for (const cand of directPerNight) {
    const v = parseDollarNum(cand);
    const r = clamp(v);
    if (r) return r;
  }

  const directMaybeTotal = [
    it.price?.discountedPrice,
    it.price?.price,
    it.price?.amount,
    it.price?.originalPrice,
    it.price?.label,
    it.pricing?.price,
    it.priceString,
    typeof it.price === 'string' || typeof it.price === 'number' ? it.price : null,
  ];
  for (const cand of directMaybeTotal) {
    if (cand == null) continue;
    const v = parseDollarNum(cand);
    if (!Number.isFinite(v)) continue;
    const r = clamp(v / divBy);
    if (r) return r;
  }

  // 4. Total-only fields
  const totals = [it.price?.total, it.pricing?.total?.amount, it.price?.breakDown?.total?.price];
  for (const cand of totals) {
    const v = parseDollarNum(cand);
    const r = clamp(v / n);
    if (r) return r;
  }

  // 5. Fallback deep scan inside it.price / it.pricing (excluding cleaning/service/tax keys)
  const scanObj = (obj, depth = 0) => {
    if (!obj || typeof obj !== 'object' || depth > 3) return null;
    for (const [k, v] of Object.entries(obj)) {
      if (/clean|service|tax|fee|discount|saving|deposit/i.test(k)) continue;
      if (typeof v === 'string' || typeof v === 'number') {
        const str = String(v);
        const mFor = str.match(/\$([\d,]+(?:\.\d+)?)\s*(?:total\s*)?for\s*(\d+)\s*nights?/i);
        if (mFor) { const r = clamp(Number(mFor[1].replace(/,/g, '')) / Math.max(1, Number(mFor[2]))); if (r) return r; }
        const num = parseDollarNum(v);
        if (Number.isFinite(num) && num >= 100) {
          const perN = /total|base/i.test(k) || isTotalQual ? num / n : num;
          const r = clamp(perN);
          if (r) return r;
        }
      } else if (v && typeof v === 'object') {
        const found = scanObj(v, depth + 1);
        if (found) return found;
      }
    }
    return null;
  };
  return scanObj(it.price) || scanObj(it.pricing) || null;
}

export function parseKestrelCalendarRows(rows, active, today) {
  const t = Math.floor(Date.parse(today + 'T00:00:00Z') / 86400000);
  const dow = (t + 4) % 7;
  const fri = t + ((5 - dow + 7) % 7 || 7);
  const friIso = new Date(fri * 86400000).toISOString().slice(0, 10);
  const toD = (s) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s) ? Math.floor(Date.parse(s.slice(0, 10) + 'T00:00:00Z') / 86400000) : NaN);
  const map = new Map();
  for (const c of active || []) {
    map.set(String(c.comp_id), { comp_id: String(c.comp_id), as_of: today, wk: null, wkBooked: false, rates30: [], rates60: [], booked30: 0, booked60: 0, booked_next30: null });
  }
  const clamp = (x) => (Number.isFinite(x) && x >= 100 && x <= 6000 ? Math.round(x) : null);
  for (const r of rows || []) {
    if (!r || typeof r !== 'object') continue;
    const rawUrl = String(r.url || '');
    const m = /\/rooms\/(\d+)/.exec(rawUrl);
    const id = String(r.id || r.listing_id || (m ? m[1] : ''));
    if (!id) continue;
    let rec = map.get(id);
    if (!rec) { rec = { comp_id: id, as_of: today, wk: null, wkBooked: false, rates30: [], rates60: [], booked30: 0, booked60: 0, booked_next30: null }; map.set(id, rec); }
    if (r.type === 'calendar' || (r.nights_30 != null && r.available_30 != null)) {
      const n30 = Number(r.nights_30), a30 = Number(r.available_30);
      if (Number.isFinite(n30) && n30 > 0 && Number.isFinite(a30) && a30 >= 0) {
        rec.booked_next30 = Math.max(0, Math.min(30, Math.round((n30 - a30) * 30 / n30)));
      } else if (Number.isFinite(Number(r.occupancy_30))) {
        const occ = Number(r.occupancy_30);
        rec.booked_next30 = Math.max(0, Math.min(30, Math.round((occ <= 1 ? occ * 30 : occ * 0.3))));
      }
      continue;
    }
    const ci = String(r.check_in || r.checkIn || '').slice(0, 10);
    const off = toD(ci) - t;
    const in30 = !ci || !Number.isFinite(off) || (off >= 0 && off <= 30);
    const in60 = !ci || !Number.isFinite(off) || (off >= 0 && off <= 60);
    const isWk = ci === friIso;
    if (r.type === 'status' || r.available === false) {
      if (isWk) rec.wkBooked = true;
      if (in30) rec.booked30 += 1;
      if (in60) rec.booked60 += 1;
      continue;
    }
    const rawNightly = r.price_nightly_effective ?? r.price_nightly ?? (Number.isFinite(Number(r.price_total)) && Number(r.nights) > 0 ? Number(r.price_total) / Number(r.nights) : null);
    const rate = clamp(Number(rawNightly));
    if (rate == null) continue;
    if (isWk && rec.wk == null) rec.wk = rate;
    if (in30) rec.rates30.push(rate);
    if (in60) rec.rates60.push(rate);
  }
  const avg = (arr) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null);
  return [...map.values()].map((rec) => {
    const weekend = rec.wk ?? rec.rates30[0] ?? rec.rates60[0] ?? null;
    const avg30 = avg(rec.rates30);
    const avg60 = avg(rec.rates60);
    const noRate = weekend == null && avg30 == null && avg60 == null;
    const sawBooked = rec.wkBooked || rec.booked30 > 0 || rec.booked60 > 0 || (rec.booked_next30 != null && rec.booked_next30 > 0);
    return {
      comp_id: rec.comp_id,
      as_of: today,
      weekend_rate: weekend,
      avg30,
      avg60,
      booked_next30: rec.booked_next30,
      rates_booked: noRate && sawBooked,
    };
  });
}

export async function fetchApifyCompRates(token, comps, today) {
  const active = (comps || []).filter((c) => c.airbnb_url && c.status === 'active');
  if (!active.length) return { items: [], diag: { passes: [], sample_unpriced: null } };

  const t = Math.floor(Date.parse(today + 'T00:00:00Z') / 86400000);
  const dow = (t + 4) % 7;
  const fri = t + ((5 - dow + 7) % 7 || 7); // upcoming Friday
  const iso = (d) => new Date(d * 86400000).toISOString().slice(0, 10);

  // Primary actor: kestrel~airbnb-prices-calendar — single run gets 60-day availability calendar (booked_next30) + 6 stay windows (weekend, 30d avg, 60d avg).
  try {
    const stays = [
      `${iso(fri)}..${iso(fri + 2)}`,
      `${iso(t + 4)}..${iso(t + 7)}`,
      `${iso(fri + 7)}..${iso(fri + 10)}`,
      `${iso(t + 18)}..${iso(t + 21)}`,
      `${iso(t + 33)}..${iso(t + 36)}`,
      `${iso(t + 48)}..${iso(t + 51)}`,
    ];
    const kestrelUrl = `https://api.apify.com/v2/acts/kestrel~airbnb-prices-calendar/run-sync-get-dataset-items?token=${encodeURIComponent(token)}&timeout=90&memory=512&maxTotalChargeUsd=0.25`;
    const kestrelBody = {
      listingIds: active.map((c) => String(c.comp_id)),
      stays,
      calendarMonths: 2,
      includeCalendarDays: false,
      adults: 2,
      currency: 'USD',
      statusRows: 'none',
    };
    const kRows = await postJSON(kestrelUrl, kestrelBody, {}, 95000);
    if (Array.isArray(kRows) && kRows.length) {
      const parsed = parseKestrelCalendarRows(kRows, active, today);
      const priced = parsed.filter((x) => x.weekend_rate != null).length;
      const calendars = parsed.filter((x) => x.booked_next30 != null).length;
      if (priced > 0 || calendars > 0) {
        return {
          items: parsed,
          diag: { actor: 'kestrel~airbnb-prices-calendar', rows: kRows.length, priced, calendars, stays },
        };
      }
    }
  } catch { /* fall through to tri_angle multi-weekend scraper */ }

  // Fallback actor: progressive weekend windows via tri_angle~airbnb-rooms-urls-scraper
  const windows = [
    { label: 'this_wknd_2n', checkIn: iso(fri), checkOut: iso(fri + 2), nights: 2 },
    { label: 'next_wknd_3n', checkIn: iso(fri + 7), checkOut: iso(fri + 10), nights: 3 },
    { label: 'future_wknd_4n', checkIn: iso(fri + 28), checkOut: iso(fri + 32), nights: 4 },
  ];

  const byId = new Map();
  let remaining = active.map((c) => ({ id: String(c.comp_id), url: c.airbnb_url }));
  let usedActor = null;
  const passes = [];
  let sampleUnpriced = null;

  for (const win of windows) {
    if (!remaining.length) break;
    const urls = remaining.map((r) => r.url);
    const actors = [
      {
        id: 'tri_angle~airbnb-rooms-urls-scraper',
        body: { startUrls: urls.map((url) => ({ url })), checkIn: win.checkIn, checkOut: win.checkOut, currency: 'USD', locale: 'en-US', adults: 2 },
      },
      {
        id: 'curious_coder~airbnb-scraper',
        body: { urls, checkIn: win.checkIn, checkOut: win.checkOut, currency: 'USD' },
      },
    ];
    let rawItems = null;
    let lastErr = null;
    for (const act of actors) {
      try {
        const u = `https://api.apify.com/v2/acts/${act.id}/run-sync-get-dataset-items?token=${encodeURIComponent(token)}&timeout=45&memory=512`;
        const res = await postJSON(u, act.body, {}, 50000);
        if (Array.isArray(res) && res.length) { rawItems = res; usedActor = act.id; break; }
      } catch (e) {
        lastErr = e;
      }
    }
    if (!rawItems) {
      passes.push({ window: win.label, checkIn: win.checkIn, nights: win.nights, requested: urls.length, returned: 0, priced: 0, error: lastErr?.message || 'no items' });
      continue;
    }
    let passPriced = 0;
    for (const it of rawItems) {
      const rawUrl = String(it.url || it.roomUrl || it.listingUrl || '');
      const m = /\/rooms\/(\d+)/.exec(rawUrl);
      const id = String(it.id || it.roomId || (m ? m[1] : ''));
      if (!id) continue;
      const rate = extractApifyNightlyPrice(it, win.nights);
      if (rate != null) {
        passPriced++;
        if (!byId.has(id) || byId.get(id).weekend_rate == null) {
          byId.set(id, { comp_id: id, as_of: today, weekend_rate: rate, check_in: win.checkIn, check_out: win.checkOut, window: win.label });
        }
      } else {
        if (!byId.has(id)) byId.set(id, { comp_id: id, as_of: today, weekend_rate: null, check_in: win.checkIn, check_out: win.checkOut, window: win.label });
        if (!sampleUnpriced) {
          sampleUnpriced = {
            id,
            window: win.label,
            keys: Object.keys(it).slice(0, 25),
            price: it.price !== undefined ? JSON.stringify(it.price).slice(0, 280) : null,
            pricing: it.pricing !== undefined ? JSON.stringify(it.pricing).slice(0, 280) : null,
          };
        }
      }
    }
    passes.push({ window: win.label, checkIn: win.checkIn, nights: win.nights, requested: urls.length, returned: rawItems.length, priced: passPriced });
    remaining = remaining.filter((r) => !(byId.get(r.id) && byId.get(r.id).weekend_rate != null));
  }

  return {
    items: [...byId.values()],
    diag: { actor: usedActor, passes, sample_unpriced: remaining.length ? sampleUnpriced : null },
  };
}

// CDOT Live Traffic (I-70 Mountain Corridor + CO-9 + US-285) via COtrip API + Keyless CDOT ArcGIS OTIS TrafficStations.
function extractFeatures(payload) {
  if (!payload) return [];
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload.features)) return payload.features;
  if (Array.isArray(payload.data)) return payload.data;
  return [];
}

function featureText(f) {
  const p = f?.properties || f || {};
  return {
    route: String(p.routeName || p.route || p.highway || p.roadwayName || p.road || '').trim(),
    type: String(p.type || p.eventType || p.category || p.condition || p.primaryCondition || '').trim(),
    severity: String(p.severity || p.impact || p.priority || '').trim(),
    desc: String(p.travelerInformationMessage || p.description || p.headline || p.message || p.name || p.locationDescription || '').trim(),
    direction: String(p.direction || p.travelDirection || '').trim(),
    condition: String(p.currentConditions?.[0]?.conditionDescription || p.roadCondition || p.surfaceStatus || p.conditionDescription || '').trim(),
    chainLaw: String(p.chainLaw || p.tractionLaw || p.restrictions || '').trim(),
    travelTime: p.travelTime || p.delay || p.estimatedDelay || null,
    updated: p.lastUpdated || p.updated || p.startTime || null,
    mpStart: Number(p.startMileMarker ?? p.milepost ?? p.beginMilepost),
    mpEnd: Number(p.endMileMarker ?? p.endMilepost),
  };
}

function matchCorridor(info) {
  const hay = `${info.route} ${info.desc}`.toUpperCase();
  const is70 = /\bI-?70\b|\bINTERSTATE\s*70\b|\b070A\b/.test(hay);
  const is285 = /\bUS-?285\b|\bHWY\s*285\b|\bSH\s*285\b|\b285D?\b/.test(hay);
  const isCO9 = /\bCO-?9\b|\bSH-?9\b|\bHWY\s*9\b|HOOSIER PASS|BRECKENRIDGE|FRISCO|SILVERTHORNE/.test(hay);
  if (is285) {
    const mtn285 = /CONIFER|BAILEY|PINE|KENOSHA|FAIRPLAY|COMO|GRANT|MORRISON|ASPEN PARK|SHAFFERS|JEFFERSON|PARK COUNTY|285/.test(hay);
    const mpOk = !Number.isFinite(info.mpStart) || (info.mpStart >= 175 && info.mpStart <= 255);
    if (mtn285 || mpOk) return 'us285';
  }
  if (is70) {
    const mtn70 = /EISENHOWER|JOHNSON|SILVERTHORNE|FRISCO|COPPER|VAIL|GEORGETOWN|IDAHO SPRINGS|FLOYD HILL|LOVELAND|SILVER PLUME|EMPIRE|GENESEE|GOLDEN|DILLON|BAKER|HERMAN|SUMMIT|CLEAR CREEK/.test(hay);
    const mpOk = !Number.isFinite(info.mpStart) || (info.mpStart >= 175 && info.mpStart <= 265);
    if (mtn70 && mpOk) return 'i70';
    if (Number.isFinite(info.mpStart) && info.mpStart >= 190 && info.mpStart <= 260) return 'i70';
  }
  if (isCO9 && /BRECKENRIDGE|FRISCO|SILVERTHORNE|BLUE RIVER|HOOSIER|ALMA|FAIRPLAY|DILLON/.test(hay)) return 'i70';
  return null;
}

export async function fetchColoradoTraffic(cotripKey) {
  const otis70Url = `https://dtdapps.codot.gov/server/rest/services/OTIS/HighwayDataExplorer/MapServer/0/query?where=${encodeURIComponent("ROUTE='070A' AND REFPT>=195 AND REFPT<=259")}&outFields=ROUTE,AADT,AADTYR,COUNTLOCATION,REFPT&returnGeometry=false&f=json&resultRecordCount=30`;
  const otis285Url = `https://dtdapps.codot.gov/server/rest/services/OTIS/HighwayDataExplorer/MapServer/0/query?where=${encodeURIComponent("ROUTE='285D' AND REFPT>=180 AND REFPT<=255")}&outFields=ROUTE,AADT,AADTYR,COUNTLOCATION,REFPT&returnGeometry=false&f=json&resultRecordCount=30`;

  const calls = [
    getJSON(otis70Url, {}, 10000),
    getJSON(otis285Url, {}, 10000),
  ];
  if (cotripKey) {
    calls.push(
      getJSON(`https://data.cotrip.org/api/v1/incidents?apiKey=${encodeURIComponent(cotripKey)}`, {}, 10000),
      getJSON(`https://data.cotrip.org/api/v1/roadConditions?apiKey=${encodeURIComponent(cotripKey)}`, {}, 10000),
      getJSON(`https://data.cotrip.org/api/v1/plannedEvents?apiKey=${encodeURIComponent(cotripKey)}`, {}, 10000),
    );
  }
  const results = await Promise.allSettled(calls);
  const parseOtis = (res) => {
    if (res.status !== 'fulfilled') return [];
    return (res.value?.features || [])
      .map((f) => f.attributes)
      .filter((a) => a && Number.isFinite(a.AADT))
      .sort((a, b) => (a.REFPT || 0) - (b.REFPT || 0))
      .map((a) => ({ mp: Math.round(a.REFPT), aadt: a.AADT, year: a.AADTYR, loc: a.COUNTLOCATION }));
  };
  const otis70 = parseOtis(results[0]);
  const otis285 = parseOtis(results[1]);

  const bucket = () => ({ incidents: [], conditions: [], chain_laws: [], planned: [], otis: [], total_state_incidents: 0 });
  const i70 = bucket();
  const us285 = bucket();
  i70.otis = otis70;
  us285.otis = otis285;

  const sources = [];
  if (otis70.length || otis285.length) sources.push('CDOT OTIS');

  let cotripLive = false;
  if (cotripKey) {
    const incRes = results[2], rcRes = results[3], peRes = results[4];
    if (incRes?.status === 'fulfilled') {
      cotripLive = true;
      const feats = extractFeatures(incRes.value);
      i70.total_state_incidents = feats.length;
      for (const f of feats) {
        const info = featureText(f);
        const cor = matchCorridor(info);
        if (!cor) continue;
        const target = cor === 'i70' ? i70 : us285;
        const item = {
          route: info.route || (cor === 'i70' ? 'I-70' : 'US-285'),
          direction: info.direction,
          type: info.type || 'Incident',
          severity: info.severity,
          desc: info.desc.slice(0, 220),
          delay: info.travelTime,
          updated: info.updated,
        };
        if (/CHAIN|TRACTION|PASSENGER VEHICLE TRACTION|CODE 15|CODE 16/i.test(`${info.type} ${info.desc} ${info.chainLaw}`)) {
          target.chain_laws.push(item);
        } else {
          target.incidents.push(item);
        }
      }
    }
    if (rcRes?.status === 'fulfilled') {
      cotripLive = true;
      for (const f of extractFeatures(rcRes.value)) {
        const info = featureText(f);
        const cor = matchCorridor(info);
        if (!cor) continue;
        const target = cor === 'i70' ? i70 : us285;
        const cond = info.condition || info.type || info.desc;
        if (!cond) continue;
        const item = {
          route: info.route || (cor === 'i70' ? 'I-70' : 'US-285'),
          desc: (info.desc || cond).slice(0, 180),
          condition: cond.slice(0, 90),
          chain: info.chainLaw || null,
        };
        if (/CHAIN|TRACTION/i.test(`${cond} ${info.chainLaw} ${info.desc}`)) {
          target.chain_laws.push(item);
        }
        target.conditions.push(item);
      }
    }
    if (peRes?.status === 'fulfilled') {
      cotripLive = true;
      for (const f of extractFeatures(peRes.value)) {
        const info = featureText(f);
        const cor = matchCorridor(info);
        if (!cor) continue;
        const target = cor === 'i70' ? i70 : us285;
        target.planned.push({
          route: info.route || (cor === 'i70' ? 'I-70' : 'US-285'),
          type: info.type || 'Planned',
          desc: info.desc.slice(0, 200),
        });
      }
    }
    if (cotripLive) sources.unshift('CDOT COtrip');
  }

  // Dedupe & cap cleanly
  const dedupe = (arr, k, max = 8) => {
    const seen = new Set(), out = [];
    for (const x of arr) { const key = String(x[k] || '').toLowerCase(); if (!key || seen.has(key)) continue; seen.add(key); out.push(x); if (out.length >= max) break; }
    return out;
  };
  for (const cor of [i70, us285]) {
    cor.incidents = dedupe(cor.incidents, 'desc', 8);
    cor.conditions = dedupe(cor.conditions, 'condition', 6);
    cor.chain_laws = dedupe(cor.chain_laws, 'desc', 4);
    cor.planned = dedupe(cor.planned, 'desc', 5);
  }

  return {
    as_of: new Date().toISOString(),
    cotrip_live: cotripLive,
    sources,
    i70,
    us285,
  };
}

// Live Ski-Demand Leading Indicators: USDA NRCS SNOTEL Hoosier Pass (531:CO:SNTL, 11,400ft) + OnTheSnow Breckenridge lifts/runs/base.
export async function fetchSkiConditions(today) {
  const t = Math.floor(Date.parse(today + 'T00:00:00Z') / 86400000);
  const begin = new Date((t - 7) * 86400000).toISOString().slice(0, 10);
  const snotelUrl = `https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data?stationTriplets=531:CO:SNTL&elements=SNWD,WTEQ&duration=DAILY&beginDate=${begin}&endDate=${today}&centralTendencyType=MEDIAN`;
  const otsUrl = 'https://www.onthesnow.com/colorado/breckenridge/skireport';

  const [snRes, otsRes] = await Promise.allSettled([
    getJSON(snotelUrl, {}, 9000),
    getText(otsUrl, { 'user-agent': 'Mozilla/5.0 (compatible; BreckhausDash/1.0)' }, 9000),
  ]);

  let snotel = null;
  if (snRes.status === 'fulfilled' && Array.isArray(snRes.value) && snRes.value[0]?.data) {
    const els = {};
    for (const d of snRes.value[0].data) {
      const code = d.stationElement?.elementCode;
      const vals = (d.values || []).filter((v) => v && v.value != null);
      if (code && vals.length) els[code] = vals[vals.length - 1];
    }
    const swe = els.WTEQ?.value ?? null;
    const med = els.WTEQ?.median ?? null;
    snotel = {
      station: 'Hoosier Pass SNOTEL (11,400ft)',
      date: els.SNWD?.date || els.WTEQ?.date || today,
      snow_depth_in: els.SNWD?.value != null ? Math.round(els.SNWD.value) : null,
      swe_in: swe != null ? Math.round(swe * 10) / 10 : null,
      swe_median_in: med != null ? Math.round(med * 10) / 10 : null,
      pct_normal: swe != null && med > 0 ? Math.round(100 * swe / med) : null,
    };
  }

  let resort = null;
  if (otsRes.status === 'fulfilled' && typeof otsRes.value === 'string') {
    const html = otsRes.value.replace(/\\"/g, '"');
    const lm = html.match(/"lifts":\{"open":(\d+),"total":(\d+)/);
    const rm = html.match(/"runs":\{"open":(\d+),"openPercent":(\d+),"total":(\d+)/);
    const sm = html.match(/"snow":\{"base":([0-9.]+|null),"middle":([0-9.]+|null),"summit":([0-9.]+|null),"last24":([0-9.]+|null),"last48":([0-9.]+|null),"last72":([0-9.]+|null)/);
    const cmToIn = (s) => (s && s !== 'null' && Number.isFinite(Number(s)) ? Math.round(Number(s) / 2.54) : null);
    if (lm || rm || sm) {
      resort = {
        lifts_open: lm ? Number(lm[1]) : null,
        lifts_total: lm ? Number(lm[2]) : null,
        lifts_pct: lm && Number(lm[2]) > 0 ? Math.round(100 * Number(lm[1]) / Number(lm[2])) : null,
        runs_open: rm ? Number(rm[1]) : null,
        runs_total: rm ? Number(rm[3]) : null,
        runs_pct: rm ? Number(rm[2]) : null,
        base_in: sm ? cmToIn(sm[1]) : null,
        snow24_in: sm ? cmToIn(sm[4]) : null,
        snow72_in: sm ? cmToIn(sm[6]) : null,
      };
    }
  }
  return (snotel || resort) ? { as_of: new Date().toISOString(), snotel, resort } : null;
}

// Keyless Demand Proxies: Wikimedia Breckenridge Ski Resort pageviews + CDOT Eisenhower Tunnel monthly counts + Ski Conditions.
export async function fetchDemandPublic(today) {
  const endMs = Date.parse(today + 'T00:00:00Z') - 864e5;
  const startMs = endMs - 30 * 864e5;
  const fmt = (ms) => new Date(ms).toISOString().slice(0, 10).replace(/-/g, '');
  const wikiUrl = `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/Breckenridge_Ski_Resort/daily/${fmt(startMs)}/${fmt(endMs)}`;
  const ejmtUrl = 'https://www.codot.gov/travel/ejmt/trafficcounts';

  const [wRes, eRes, skiRes] = await Promise.allSettled([
    getJSON(wikiUrl, {}, 10000),
    getText(ejmtUrl, {}, 12000),
    fetchSkiConditions(today),
  ]);

  let wiki = null;
  if (wRes.status === 'fulfilled' && Array.isArray(wRes.value?.items)) {
    const items = wRes.value.items;
    const views = items.map((x) => Number(x.views) || 0);
    const avg = (a) => (a.length ? Math.round(a.reduce((s, v) => s + v, 0) / a.length) : null);
    const avg7 = avg(views.slice(-7));
    const avgPrior = avg(views.slice(-28, -7));
    const deltaPct = avg7 != null && avgPrior ? Math.round(100 * (avg7 - avgPrior) / avgPrior) : null;
    wiki = {
      article: 'Breckenridge Ski Resort',
      latest_date: items.length ? `${items[items.length - 1].timestamp.slice(0, 4)}-${items[items.length - 1].timestamp.slice(4, 6)}-${items[items.length - 1].timestamp.slice(6, 8)}` : null,
      latest_views: views.length ? views[views.length - 1] : null,
      avg7,
      avgPrior,
      delta_pct: deltaPct,
      spark: views,
    };
  }

  let tunnel = null;
  if (eRes.status === 'fulfilled' && typeof eRes.value === 'string') {
    const html = eRes.value;
    const parseYear = (yr) => {
      const re = new RegExp(`${yr}\\s+Traffic\\s+Counts[\\s\\S]*?<table[^>]*>([\\s\\S]*?)<\\/table>`, 'i');
      const m = re.exec(html);
      if (!m) return [];
      const rows = [];
      for (const tr of m[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
        const cells = [...tr[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => c[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim());
        if (cells.length >= 5 && /^(January|February|March|April|May|June|July|August|September|October|November|December)$/i.test(cells[0])) {
          const num = (s) => { const n = Number(String(s || '').replace(/[^0-9]/g, '')); return Number.isFinite(n) && n > 0 ? n : null; };
          const total = num(cells[3]);
          if (total) {
            rows.push({ month: cells[0].slice(0, 3), eb: num(cells[1]), wb: num(cells[2]), total, daily: num(cells[4]) });
          }
        }
      }
      return rows;
    };
    const y2026 = parseYear(2026);
    const y2025 = parseYear(2025);
    const y2024 = parseYear(2024);
    const latest = y2026.length ? y2026[y2026.length - 1] : null;
    const same2025 = latest ? y2025.find((r) => r.month === latest.month) : null;
    const ytd26 = y2026.reduce((s, r) => s + r.total, 0);
    const ytd25 = y2026.reduce((s, r) => s + (y2025.find((x) => x.month === r.month)?.total || 0), 0);
    const ytd24 = y2026.reduce((s, r) => s + (y2024.find((x) => x.month === r.month)?.total || 0), 0);
    tunnel = {
      latest_month: latest ? latest.month : null,
      latest_total: latest ? latest.total : null,
      latest_daily: latest ? latest.daily : null,
      yoy_month_pct: latest && same2025 ? Math.round(1000 * (latest.total - same2025.total) / same2025.total) / 10 : null,
      ytd_2026: ytd26 || null,
      ytd_2025: ytd25 || null,
      ytd_2024: ytd24 || null,
      ytd_yoy_pct: ytd26 && ytd25 ? Math.round(1000 * (ytd26 - ytd25) / ytd25) / 10 : null,
      months_2026: y2026,
      months_2025: y2025,
      months_2024: y2024,
    };
  }

  const ski = skiRes.status === 'fulfilled' ? skiRes.value : null;
  return { as_of: new Date().toISOString(), wiki, tunnel, ski };
}

async function shortHash(s) {
  const b = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(String(s)));
  return [...new Uint8Array(b)].slice(0, 5).map((x) => x.toString(16).padStart(2, '0')).join('');
}
