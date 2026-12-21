import * as C from './compute.js';
import { cockpitPolicy, isMoveId } from './agentPolicy.js';
import { bookingsBrief } from './bookingsBrief.js';
import { answerQuestion, callGemini, chatPacket, DEFAULT_GEMINI_MODEL } from './agentChat.js';
import {
  fetchWeather,
  mockWeather,
  fetchHospitableReservations,
  fetchHospitableCalendar,
  fetchHospitableLiveQuote,
  fetchPriceLabsLive,
  fetchGoogleTrends,
  fetchApifyCompRates,
  fetchColoradoTraffic,
  fetchDemandPublic,
} from './sources.js';

const PUBLIC = new Set(['/login', '/login.html', '/login.js', '/app.css', '/style.css', '/manifest.webmanifest', '/sw.js', '/favicon.ico']);
const SESSION_DAYS = 30;
const enc = new TextEncoder();

// ---------- small bounded cache (prevents unbounded memory growth) ----------
class LRU {
  constructor(max) { this.max = max; this.m = new Map(); }
  get(k) { const v = this.m.get(k); if (!v) return; if (v.exp < Date.now()) { this.m.delete(k); return; } this.m.delete(k); this.m.set(k, v); return v.val; }
  set(k, val, ttl) { this.m.delete(k); this.m.set(k, { val, exp: Date.now() + ttl }); while (this.m.size > this.max) this.m.delete(this.m.keys().next().value); }
  del(prefix) { for (const k of [...this.m.keys()]) if (k.startsWith(prefix)) this.m.delete(k); }
  get size() { return this.m.size; }
}
const cache = new LRU(256);
const inflight = new Map();

// ---------- helpers ----------
const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra } });
const err = (status, msg) => json({ error: msg }, status);
async function hmac(key, msg) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(msg))))).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function safeEq(a, b) { if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }
// ---------- owner password (PBKDF2-SHA256, WebCrypto) ----------
const PBKDF2_ITER = 100000; // Cloudflare Workers caps PBKDF2 at 100,000 iterations
const b64u = (u8) => btoa(String.fromCharCode(...u8)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function pbkdf2(password, salt, iter) {
  const k = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, k, 256));
}
async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$sha256$${PBKDF2_ITER}$${b64u(salt)}$${b64u(await pbkdf2(password, salt, PBKDF2_ITER))}`;
}
async function verifyPassword(password, stored) {
  try {
    const [alg, h, it, salt, hash] = String(stored).split('$');
    const iter = Number(it);
    if (alg !== 'pbkdf2' || h !== 'sha256' || !(iter >= 1000 && iter <= PBKDF2_ITER) || !salt || !hash) return false;
    return safeEq(b64u(await pbkdf2(password, unb64u(salt), iter)), hash);
  } catch { return false; }
}
// Password-set time per tenant, cached briefly. Sessions issued before it (or any session while no password is set) are rejected.
const pwState = new LRU(50);
async function passwordSetAt(env, tid) {
  const hit = pwState.get(tid); if (hit !== undefined) return hit.at;
  const r = await env.DB.prepare('SELECT password_hash, password_set_at FROM tenants WHERE id=?').bind(tid).first();
  const at = r && r.password_hash ? Number(r.password_set_at) || 0 : null;
  pwState.set(tid, { at }, 15e3); return at;
}
function cookie(req, name) { const c = req.headers.get('cookie') || ''; for (const p of c.split(/;\s*/)) { const i = p.indexOf('='); if (i > 0 && p.slice(0, i) === name) return p.slice(i + 1); } return null; }
async function once(key, fn) { if (inflight.has(key)) return inflight.get(key); const p = fn().finally(() => inflight.delete(key)); inflight.set(key, p); return p; }

async function makeSession(env, tenant) {
  const exp = Date.now() + SESSION_DAYS * 864e5; const body = `${tenant}.${exp}`;
  return `${body}.${await hmac(env.SESSION_SECRET, body)}`;
}
async function readSession(env, req) {
  // Cloudflare Access mode (production plan): trust only a verified Access JWT, mapped email -> tenant.
  if (env.ACCESS_AUD && env.ACCESS_TEAM_DOMAIN) return accessSession(env, req);
  const v = cookie(req, 'bh'); if (!v || v.length > 300) return null;
  const parts = v.split('.'); if (parts.length !== 3) return null;
  const [t, exp, sig] = parts;
  if (!/^[a-z0-9-]{1,40}$/.test(t) || !(Number(exp) > Date.now())) return null;
  if (!env.SESSION_SECRET || !safeEq(sig, await hmac(env.SESSION_SECRET, `${t}.${exp}`))) return null;
  const setAt = await passwordSetAt(env, t).catch(() => null);
  if (setAt === null || (Number(exp) - SESSION_DAYS * 864e5) < setAt) return null;
  return { tenant: t, actor: 'shared-login' };
}
// --- Cloudflare Access JWT verification (STUB: wired, not exercised locally; enable at deploy) ---
let jwks = null, jwksAt = 0;
async function accessSession(env, req) {
  const tok = req.headers.get('cf-access-jwt-assertion'); if (!tok) return null;
  const [h, p, s] = tok.split('.'); if (!s) return null;
  const dec = (x) => JSON.parse(atob(x.replace(/-/g, '+').replace(/_/g, '/')));
  const head = dec(h), pay = dec(p);
  if (Date.now() - jwksAt > 3600e3) { jwks = (await (await fetch(`https://${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`)).json()).keys; jwksAt = Date.now(); }
  const jwk = jwks.find((k) => k.kid === head.kid); if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const sig = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, enc.encode(`${h}.${p}`)))) return null;
  const aud = Array.isArray(pay.aud) ? pay.aud : [pay.aud];
  if (!aud.includes(env.ACCESS_AUD) || pay.exp * 1000 < Date.now()) return null;
  const map = JSON.parse(env.ACCESS_EMAIL_TENANTS || '{}'); const t = map[(pay.email || '').toLowerCase()];
  return t ? { tenant: t, actor: 'shared-login' } : null;
}

// ---------- data loading (always tenant-scoped) ----------
async function loadTenant(env, tid, ctx) {
  const key = `t:${tid}`; const hit = cache.get(key); if (hit) return hit;
  return once(key, async () => {
    const DB = env.DB;
    // Hop 1: run all independent tenant tables in a single parallel batch.
    const [tenant, res, snaps, asofs, comps, excludedComps, compSnaps, plFeed] = await Promise.all([
      DB.prepare('SELECT * FROM tenants WHERE id=?').bind(tid).first(),
      DB.prepare('SELECT platform,booked,arrive,depart,nights,revenue_cents,status,owner_stay FROM reservations WHERE tenant_id=?').bind(tid).all(),
      DB.prepare('SELECT source,as_of,label,json FROM snapshots WHERE tenant_id=?').bind(tid).all(),
      DB.prepare('SELECT DISTINCT as_of FROM price_history WHERE tenant_id=? ORDER BY as_of DESC LIMIT 2').bind(tid).all(),
      // Active apples-to-apples comps (up to 12).
      DB.prepare("SELECT comp_id,name,area,airbnb_url,beds,baths,sleeps,status FROM market_comps WHERE tenant_id=? AND status='active' ORDER BY sort, name LIMIT 12").bind(tid).all().then((r) => r.results).catch(() => []),
      DB.prepare("SELECT comp_id,name,area,beds,baths,sleeps,status FROM market_comps WHERE tenant_id=? AND status='excluded' ORDER BY sort, name LIMIT 12").bind(tid).all().then((r) => r.results).catch(() => []),
      DB.prepare("SELECT comp_id,as_of,weekend_rate,avg30,avg60,booked_next30 FROM market_comp_snapshots WHERE tenant_id=? AND as_of >= date('now','-45 days') ORDER BY as_of DESC LIMIT 1200").bind(tid).all().then((r) => r.results).catch(() => []),
      DB.prepare('SELECT as_of,source,listing_id,notes FROM pricelabs_market_feed WHERE tenant_id=? ORDER BY as_of DESC LIMIT 1').bind(tid).first().catch(() => null),
    ]);
    if (!tenant) return null;
    const snap = {}; for (const s of snaps.results) snap[s.source] = { as_of: s.as_of, label: s.label, data: JSON.parse(s.json) };
    const pq = (a) => DB.prepare('SELECT stay_date,price,booked,min_stay,demand FROM price_history WHERE tenant_id=? AND as_of=? ORDER BY stay_date LIMIT 1000').bind(tid, a).all().then((r) => r.results);
    const a0 = asofs.results[0] && asofs.results[0].as_of;
    const a1 = asofs.results[1] && asofs.results[1].as_of;
    const cut = a0 ? C.fromDay(C.toDay(a0) - 7) : null;
    // Hop 2: fetch latest prices, prior prices, 7-day-old cutoff date, and PriceLabs market nights in parallel.
    const [prices, prevPrices, oldAsOfRow, plFeedNights] = await Promise.all([
      a0 ? pq(a0) : Promise.resolve([]),
      a1 ? pq(a1) : Promise.resolve(null),
      cut ? DB.prepare('SELECT MAX(as_of) a FROM price_history WHERE tenant_id=? AND as_of<=?').bind(tid, cut).first().catch(() => null) : Promise.resolve(null),
      plFeed
        ? DB.prepare('SELECT stay_date,bedroom_set,median,p75,p90,n,breckhaus_list,breckhaus_open FROM pricelabs_market_feed_nights WHERE tenant_id=? AND as_of=? ORDER BY stay_date, bedroom_set').bind(tid, plFeed.as_of).all().then((r) => r.results || []).catch(() => [])
        : Promise.resolve([]),
    ]);
    let oldAsOf = null, oldPrices = null;
    if (oldAsOfRow && oldAsOfRow.a) {
      oldAsOf = oldAsOfRow.a;
      oldPrices = oldAsOf === a1 ? prevPrices : (oldAsOf === a0 ? prices : await pq(oldAsOf));
    }
    const idx = C.buildNightIndex(res.results);
    const val = { tenant, reservations: res.results, idx, comps, excludedComps, compSnaps, oldAsOf, oldPrices, resCount: res.results.length, platforms: countBy(res.results), snap, prices, prevPrices, pricesAsOf: a0, plFeed, plFeedNights };
    cache.set(key, val, 60e3);
    if (ctx) {
      const today = env.TODAY_OVERRIDE || C.todayDenver();
      ctx.waitUntil(maybeRefreshHospitable(env, tenant, snap).catch(() => {}));
      ctx.waitUntil(maybeRefreshPriceLabs(env, tenant, snap, today).catch(() => {}));
      ctx.waitUntil(maybeRefreshApifyComps(env, tenant, comps, snap, today).catch(() => {}));
    }
    return val;
  });
}
function countBy(rows) { const o = {}; for (const r of rows) if (r.status === 'accepted' && r.revenue_cents > 0) o[r.platform] = (o[r.platform] || 0) + 1; return o; }

async function maybeRefreshHospitable(env, tenant, snap, force = false) {
  if (env.MOCK_UPSTREAM === '1' || !tenant.hospitable_secret_name || !tenant.hospitable_property_id) return { skipped: true };
  const token = env[tenant.hospitable_secret_name]; if (!token) return { skipped: true };
  const last = snap.hospitable_sync && Date.parse(snap.hospitable_sync.as_of);
  const calLast = snap.hospitable_calendar && Date.parse(snap.hospitable_calendar.as_of);
  const hasGuestCal = Boolean(snap.hospitable_calendar && snap.hospitable_calendar.data && snap.hospitable_calendar.data.guest_calendar_synced);
  if (!force && hasGuestCal && last && Date.now() - last < 3600e3 && calLast && Date.now() - calLast < 3600e3) return { cached: true };
  return once(`hsync:${tenant.id}`, async () => {
    const today = env.TODAY_OVERRIDE || C.todayDenver();
    const calRange = C.hospitableCalendarRange(today);
    const [resR, calR] = await Promise.allSettled([
      fetchHospitableReservations(token, tenant.hospitable_property_id),
      fetchHospitableCalendar(token, tenant.hospitable_property_id, calRange.startDate, calRange.endDate),
    ]);
    const batch = [];
    let rowsCount = 0;
    let calDays = 0;
    if (resR.status === 'fulfilled') {
      const rows = resR.value;
      rowsCount = rows.length;
      const st = env.DB.prepare('INSERT OR REPLACE INTO reservations (tenant_id,rid,platform,booked,arrive,depart,nights,revenue_cents,status,owner_stay,source) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
      for (const r of rows) batch.push(st.bind(tenant.id, r.rid, r.platform, r.booked, r.arrive, r.depart, r.nights, r.revenue_cents, r.status, r.owner_stay, 'hospitable'));
      batch.push(env.DB.prepare('INSERT OR REPLACE INTO snapshots (tenant_id,source,as_of,label,json) VALUES (?,?,?,?,?)').bind(tenant.id, 'hospitable_sync', new Date().toISOString(), 'REAL', JSON.stringify({ rows: rows.length })));
    }
    if (calR.status === 'fulfilled' && calR.value && Array.isArray(calR.value.days) && calR.value.days.length) {
      calDays = calR.value.days.length;
      batch.push(env.DB.prepare('INSERT OR REPLACE INTO snapshots (tenant_id,source,as_of,label,json) VALUES (?,?,?,?,?)').bind(tenant.id, 'hospitable_calendar', calR.value.as_of, 'REAL', JSON.stringify(calR.value)));
    }
    if (!batch.length) {
      const errMsg = (resR.status === 'rejected' && resR.reason?.message) || (calR.status === 'rejected' && calR.reason?.message) || 'hospitable sync failed';
      throw new Error(errMsg);
    }
    for (let i = 0; i < batch.length; i += 100) await env.DB.batch(batch.slice(i, i + 100));
    cache.del(`t:${tenant.id}`); cache.del(`b:${tenant.id}`);
    return { ok: true, rows: rowsCount, calendar_days: calDays };
  });
}

async function maybeRefreshPriceLabs(env, tenant, snap, today, force = false) {
  if (env.MOCK_UPSTREAM === '1' || !env.PRICELABS_API_KEY || !tenant.pricelabs_listing_id) return { skipped: true };
  const last = snap.pricelabs_api_sync && Date.parse(snap.pricelabs_api_sync.as_of);
  if (!force && last && Date.now() - last < 6 * 3600e3) return { cached: true };
  return once(`plsync:${tenant.id}`, async () => {
    const live = await fetchPriceLabsLive(env.PRICELABS_API_KEY, tenant.pricelabs_listing_id, tenant.pricelabs_pms || 'smartbnb', today);
    const batch = [];
    if (live.nightRows.length) {
      batch.push(env.DB.prepare('INSERT OR REPLACE INTO pricelabs_market_feed (tenant_id,as_of,source,listing_id,notes) VALUES (?,?,?,?,?)').bind(tenant.id, live.as_of, live.source, live.listing_id, 'Live read-only PriceLabs Customer API v1 pull'));
      const nst = env.DB.prepare('INSERT OR REPLACE INTO pricelabs_market_feed_nights (tenant_id,as_of,stay_date,bedroom_set,median,p75,p90,n,breckhaus_list,breckhaus_open) VALUES (?,?,?,?,?,?,?,?,?,?)');
      for (const n of live.nightRows) batch.push(nst.bind(tenant.id, live.as_of, n.stay_date, n.bedroom_set, n.median, n.p75, n.p90, n.n, n.breckhaus_list, n.breckhaus_open));
    }
    if (live.listingPrices.length) {
      const pst = env.DB.prepare('INSERT OR REPLACE INTO price_history (tenant_id,as_of,stay_date,price,booked,min_stay,demand) VALUES (?,?,?,?,?,?,?)');
      for (const p of live.listingPrices) batch.push(pst.bind(tenant.id, today, p.stay_date, p.price, p.booked, p.min_stay, p.demand));
    }
    batch.push(env.DB.prepare('INSERT OR REPLACE INTO snapshots (tenant_id,source,as_of,label,json) VALUES (?,?,?,?,?)').bind(tenant.id, 'pricelabs_api_sync', live.as_of, 'REAL', JSON.stringify({ nights: live.nightRows.length, prices: live.listingPrices.length, categories: live.categories, occ_peaks: live.occPeaks.length })));
    for (let i = 0; i < batch.length; i += 100) await env.DB.batch(batch.slice(i, i + 100));
    cache.del(`t:${tenant.id}`); cache.del(`b:${tenant.id}`);
    return { ok: true, nights: live.nightRows.length, prices: live.listingPrices.length };
  });
}

async function maybeRefreshApifyComps(env, tenant, comps, snap, today, force = false) {
  if (env.MOCK_UPSTREAM === '1' || !env.APIFY_API_TOKEN || !(comps && comps.length)) return { skipped: true };
  const prev = snap.apify_comps_sync;
  const last = prev && Date.parse(prev.as_of);
  const prevPriced = prev && prev.data && Number(prev.data.priced || 0);
  const ttl = prevPriced > 0 ? 24 * 3600e3 : 10 * 60e3;
  if (!force && last && Date.now() - last < ttl) return { cached: true, priced: prevPriced };
  return once(`apifysync:${tenant.id}`, async () => {
    const res = await fetchApifyCompRates(env.APIFY_API_TOKEN, comps, today);
    const items = Array.isArray(res) ? res : (res.items || []);
    const diag = Array.isArray(res) ? null : (res.diag || null);
    const batch = [];
    const st = env.DB.prepare('INSERT INTO market_comp_snapshots (tenant_id,comp_id,as_of,weekend_rate,avg30,avg60,booked_next30) VALUES (?,?,?,?,?,?,?) ON CONFLICT(tenant_id,comp_id,as_of) DO UPDATE SET weekend_rate = COALESCE(excluded.weekend_rate, market_comp_snapshots.weekend_rate), avg30 = COALESCE(excluded.avg30, market_comp_snapshots.avg30), avg60 = COALESCE(excluded.avg60, market_comp_snapshots.avg60), booked_next30 = COALESCE(excluded.booked_next30, market_comp_snapshots.booked_next30)');
    let priced = 0, calendars = 0;
    for (const it of items) {
      const hasAny = it.weekend_rate != null || it.avg30 != null || it.avg60 != null || it.booked_next30 != null;
      if (it.weekend_rate != null) priced++;
      if (it.booked_next30 != null) calendars++;
      if (hasAny) {
        batch.push(st.bind(tenant.id, it.comp_id, it.as_of, it.weekend_rate ?? null, it.avg30 ?? null, it.avg60 ?? null, it.booked_next30 ?? null));
      }
    }
    const meta = { checked: items.length, priced, calendars, ...(diag || {}) };
    batch.push(env.DB.prepare('INSERT OR REPLACE INTO snapshots (tenant_id,source,as_of,label,json) VALUES (?,?,?,?,?)').bind(tenant.id, 'apify_comps_sync', new Date().toISOString(), 'REAL', JSON.stringify(meta)));
    for (let i = 0; i < batch.length; i += 100) await env.DB.batch(batch.slice(i, i + 100));
    cache.del(`t:${tenant.id}`); cache.del(`b:${tenant.id}`);
    return { ok: true, ...meta };
  });
}

async function getTrends(env, tenant, snap, force = false, ctx = null) {
  if (env.MOCK_UPSTREAM === '1' || !env.SERPAPI_API_KEY) return snap.demand_trends ? snap.demand_trends.data : null;
  const cached = snap.demand_trends;
  const last = cached && Date.parse(cached.as_of);
  if (!force && last && Date.now() - last < 24 * 3600e3) return cached.data;
  const run = () => once(`trends:${tenant.id}`, async () => {
    try {
      const data = await fetchGoogleTrends(env.SERPAPI_API_KEY);
      await env.DB.prepare('INSERT OR REPLACE INTO snapshots (tenant_id,source,as_of,label,json) VALUES (?,?,?,?,?)').bind(tenant.id, 'demand_trends', data.as_of, 'REAL', JSON.stringify(data)).run();
      cache.del(`t:${tenant.id}`); cache.del(`b:${tenant.id}`);
      return data;
    } catch {
      return cached ? cached.data : null;
    }
  });
  if (!force && cached && cached.data && ctx) { ctx.waitUntil(run().catch(() => {})); return cached.data; }
  return run();
}

async function getDemandPublic(env, tenant, snap, today, force = false, ctx = null) {
  if (env.MOCK_UPSTREAM === '1') return null;
  const cached = snap.demand_public;
  const last = cached && Date.parse(cached.as_of);
  if (!force && last && Date.now() - last < 12 * 3600e3) return cached.data;
  const run = () => once(`dempub:${tenant.id}`, async () => {
    try {
      const data = await fetchDemandPublic(today);
      await env.DB.prepare('INSERT OR REPLACE INTO snapshots (tenant_id,source,as_of,label,json) VALUES (?,?,?,?,?)').bind(tenant.id, 'demand_public', data.as_of, 'REAL', JSON.stringify(data)).run();
      cache.del(`t:${tenant.id}`); cache.del(`b:${tenant.id}`);
      return data;
    } catch {
      return cached ? cached.data : null;
    }
  });
  if (!force && cached && cached.data && ctx) { ctx.waitUntil(run().catch(() => {})); return cached.data; }
  return run();
}

async function getTraffic(env, tenant, snap, force = false, ctx = null) {
  if (env.MOCK_UPSTREAM === '1') return null;
  const key = `traf:${tenant.id}`;
  const hit = !force && cache.get(key);
  if (hit) return hit;
  const cached = snap && snap.traffic_corridors;
  const last = cached && Date.parse(cached.as_of);
  if (!force && cached && cached.data && last && Date.now() - last < 15 * 60e3) {
    cache.set(key, cached.data, 10 * 60e3);
    return cached.data;
  }
  const run = () => once(key, async () => {
    try {
      const data = await fetchColoradoTraffic(env.CDOT_COTRIP_API_KEY);
      cache.set(key, data, 10 * 60e3);
      await env.DB.prepare('INSERT OR REPLACE INTO snapshots (tenant_id,source,as_of,label,json) VALUES (?,?,?,?,?)').bind(tenant.id, 'traffic_corridors', data.as_of, 'REAL', JSON.stringify(data)).run().catch(() => {});
      return data;
    } catch {
      return cached ? cached.data : null;
    }
  });
  if (!force && cached && cached.data && ctx) {
    cache.set(key, cached.data, 2 * 60e3);
    ctx.waitUntil(run().catch(() => {}));
    return cached.data;
  }
  return run();
}

async function getWeather(env, today, tenant = null, snap = null, force = false, ctx = null) {
  if (env.MOCK_UPSTREAM === '1') return mockWeather(today);
  const key = `wx:${today}`;
  const hit = !force && cache.get(key);
  if (hit) return hit;
  const cached = snap && snap.weather_live;
  const last = cached && Date.parse(cached.as_of);
  if (!force && cached && cached.data && last && Date.now() - last < 30 * 60e3) {
    cache.set(key, cached.data, 30 * 60e3);
    return cached.data;
  }
  const run = () => once(key, async () => {
    try {
      const w = await fetchWeather();
      cache.set(key, w, 30 * 60e3);
      if (tenant && env.DB) {
        await env.DB.prepare('INSERT OR REPLACE INTO snapshots (tenant_id,source,as_of,label,json) VALUES (?,?,?,?,?)')
          .bind(tenant.id, 'weather_live', new Date().toISOString(), w.label || 'REAL', JSON.stringify(w)).run().catch(() => {});
      }
      return w;
    } catch {
      if (cached && cached.data) return cached.data;
      const w = { ...mockWeather(today), label: 'EXAMPLE', note: 'weather sources unreachable' };
      cache.set(key, w, 5 * 60e3);
      return w;
    }
  });
  if (!force && cached && cached.data && ctx) {
    cache.set(key, cached.data, 5 * 60e3);
    ctx.waitUntil(run().catch(() => {}));
    return cached.data;
  }
  return run();
}

async function decisionsMap(env, tid) {
  const r = await env.DB.prepare('SELECT ref,action,at FROM flag_state WHERE tenant_id=? LIMIT 500').bind(tid).all();
  const m = {}; for (const d of r.results) m[d.ref] = d; return m;
}
// Comp ranking runs inside D1/SQLite: only the top k rows ever reach the Worker (flat memory, low CPU).
async function topComps(env, tid, subj, k = 25) {
  const b = [Math.round(subj.beds), subj.baths, subj.sqft, subj.sleeps, subj.sauna ? 1 : 0, subj.hot_tub ? 1 : 0, subj.game_room ? 1 : 0];
  const key = `c:${tid}:${b.join(',')}`; const hit = cache.get(key); if (hit) return hit;
  const [top, cnt] = await Promise.all([
    env.DB.prepare(`SELECT beds,baths,sqft,sleeps,sauna,hot_tub,game_room,adr,occ,label,${C.COMP_SCORE_SQL} AS score FROM comps WHERE tenant_id=?8 AND beds BETWEEN ?1-1 AND ?1+1 ORDER BY score LIMIT ${k}`).bind(...b, tid).all(),
    env.DB.prepare('SELECT COUNT(*) n FROM comps WHERE tenant_id=?').bind(tid).first(),
  ]);
  const out = C.summarizeComps(top.results, cnt.n); cache.set(key, out, 5 * 60e3); return out;
}
// Per-tenant write throttle so a stuck client (or attacker with a session) can't flood the log.
const writes = new LRU(1000);
function writeAllowed(tid) { const n = (writes.get(tid) || 0) + 1; writes.set(tid, n, 60e3); return n <= 120; }

async function bundle(env, s, ctx, url) {
  const tid = s.tenant; const today = env.TODAY_OVERRIDE || C.todayDenver();
  const T = await loadTenant(env, tid, ctx); if (!T) return null;
  const key = `b:${tid}:${today}`; let base = cache.get(key);
  if (!base) {
    base = await once(key, async () => {
      const pl = T.snap.pricelabs_metrics && T.snap.pricelabs_metrics.data;
      const mk = T.snap.pricelabs_market; const rp = T.snap.revenue_pulse;
      const stats = C.statsBlock(T.idx, today, T.tenant.listing_start);
      let flags = C.buildFlags({ today, pl, prices: T.prices, prevPrices: T.prevPrices, rp: rp && rp.data });
      const dyd = (src) => { const x = T.snap[src]; return x && x.data && x.data.date >= C.fromDay(C.toDay(today) - 1) ? x.data : null; };
      const da = dyd('daily_alerts');
      if (da && Array.isArray(da.flags)) {
        const have = new Set(flags.map((f) => f.id));
        const coveredDropDates = new Set();
        for (const f of flags) {
          const dm = /^drop-(\d{4}-\d{2}-\d{2})(?:-(\d+)n)?$/.exec(f.id || '');
          if (dm) {
            const start = C.toDay(dm[1]), cnt = dm[2] ? Number(dm[2]) : 1;
            for (let i = 0; i < cnt; i++) coveredDropDates.add(C.fromDay(start + i));
          }
        }
        const hasPaceFlag = flags.some((f) => f.kind === 'pace');
        const extra = da.flags.filter((f) => {
          if (!f || typeof f.id !== 'string' || !/^[a-z0-9-]{1,60}$/.test(f.id)) return false;
          if (have.has(f.id) || /^pace-ly-\d+$/.test(f.id)) return false;
          if (f.kind === 'pace' && hasPaceFlag) return false;
          const dm = /^drop-(\d{4}-\d{2}-\d{2})$/.exec(f.id);
          if (dm && coveredDropDates.has(dm[1])) return false;
          return true;
        });
        // Group consecutive single-date rate_drop alerts from daily_alerts so they never spam or duplicate grouped ranges
        const nonDrops = extra.filter((f) => f.kind !== 'rate_drop' || !/^drop-\d{4}-\d{2}-\d{2}$/.test(f.id));
        const rawDrops = extra
          .filter((f) => f.kind === 'rate_drop' && /^drop-\d{4}-\d{2}-\d{2}$/.test(f.id))
          .map((f) => {
            const d = f.id.slice(5);
            const pm = /\$(\d[\d,]*)\s*(?:→|->)\s*\$(\d[\d,]*)/.exec(f.title || '');
            return { f, d, day: C.toDay(d), o: pm ? pm[1] : null, n: pm ? pm[2] : null };
          })
          .sort((a, b) => a.day - b.day);
        const groupedDrops = [];
        for (const x of rawDrops) {
          const last = groupedDrops[groupedDrops.length - 1];
          if (last && x.o && x.n && x.day === last.endDay + 1 && x.o === last.o && x.n === last.n) {
            last.end = x.d; last.endDay = x.day; last.count++;
          } else {
            groupedDrops.push({ start: x.d, end: x.d, startDay: x.day, endDay: x.day, o: x.o, n: x.n, count: 1, f: x.f });
          }
        }
        const mergedDrops = groupedDrops.map((g) => {
          if (g.count === 1 || !g.o || !g.n) return { id: g.f.id, kind: g.f.kind, sev: g.f.sev, label: g.f.label, title: g.f.title, why: g.f.why, suggest: '' };
          const oNum = Number(g.o.replace(/,/g, '')), nNum = Number(g.n.replace(/,/g, ''));
          const pctDrop = oNum ? Math.round(100 - (100 * nNum) / oNum) : 0;
          const span = g.start.slice(0, 7) === g.end.slice(0, 7)
            ? `${C.dlabel(g.startDay)}–${Number(g.end.slice(8, 10))} (${g.count} nts)`
            : `${C.dlabel(g.startDay)}–${C.dlabel(g.endDay)} (${g.count} nts)`;
          return {
            id: `drop-${g.start}-${g.count}n`,
            kind: 'rate_drop',
            sev: pctDrop >= 15 ? 'high' : 'med',
            label: g.f.label || 'REAL',
            title: `${span}: $${g.o} → $${g.n}${pctDrop ? ` (−${pctDrop}%)` : ''}`,
            why: g.f.why || 'Down vs prior snapshot.',
            suggest: '',
          };
        });
        flags = [...flags, ...nonDrops.map((f) => ({ id: f.id, kind: f.kind, sev: f.sev, label: f.label, title: f.title, why: f.why, suggest: '' })), ...mergedDrops].slice(0, 25);
      }
      const dm = dyd('daily_moves'), bi = dyd('borrowed_ideas');
      const ds = T.snap.daily_alerts ? { date: T.snap.daily_alerts.data.date, as_of: T.snap.daily_alerts.as_of, stale: !da, pace: T.snap.daily_alerts.data.pace || null } : null;
      const peaks = mk ? mk.data.occ_peaks.map((p) => ({ date: p.date, what: `market occupancy ${p.occupancy}%` })) : [];
      const [wx, traffic, trends, demandPublic] = await Promise.all([
        getWeather(env, today, T.tenant, T.snap, false, ctx),
        getTraffic(env, T.tenant, T.snap, false, ctx),
        getTrends(env, T.tenant, T.snap, false, ctx),
        getDemandPublic(env, T.tenant, T.snap, today, false, ctx),
      ]);
      const plAsOf = T.snap.pricelabs_api_sync?.as_of || T.snap.pricelabs_metrics?.as_of || null;
      const out = {
        today, tenant: { id: T.tenant.id, name: T.tenant.name, data_label: T.tenant.data_label, beds: T.tenant.beds, baths: T.tenant.baths, sqft: T.tenant.sqft, sleeps: T.tenant.sleeps, listing_start: T.tenant.listing_start, amenities: JSON.parse(T.tenant.amenities || '[]'), billing: { plan: T.tenant.plan, status: T.tenant.billing_status } },
        sources: {
          hospitable: { label: T.tenant.data_label === 'EXAMPLE' ? 'EXAMPLE' : 'REAL', rows: T.resCount, synced: T.snap.hospitable_sync ? T.snap.hospitable_sync.as_of : 'seed pull 2026-11-18 (read-only GET)' },
          pricelabs: plAsOf ? { label: 'REAL', as_of: plAsOf, via: T.snap.pricelabs_api_sync ? 'PriceLabs API v1' : 'PriceLabs read-only pull' } : null,
          apify: T.snap.apify_comps_sync ? { label: 'REAL', as_of: T.snap.apify_comps_sync.as_of, ...T.snap.apify_comps_sync.data } : (env.APIFY_API_TOKEN ? { label: 'REAL', pending: true } : null),
          serpapi: trends ? { label: 'REAL', as_of: trends.as_of } : (env.SERPAPI_API_KEY ? { label: 'REAL', pending: true } : null),
          traffic: traffic ? { label: 'REAL', as_of: traffic.as_of, cotrip_live: traffic.cotrip_live, sources: traffic.sources } : null,
          revenue_pulse: rp ? { label: rp.label || 'SNAPSHOT', as_of: rp.as_of } : null,
          weather: { label: wx.label, sources: wx.sources },
          daily_sync: ds,
        },
        moves: dm ? dm.moves : null, moves_date: dm ? dm.date : null, borrowed: bi ? bi.picks : null, borrowed_date: bi ? bi.date : null,
        stats, flags,
        pace_3yr: C.bookingPace3Yr(T.reservations, T.idx, today, T.tenant.listing_start),
        pl: pl ? { occ: pick(pl.listing.occupancy), stly: pick(pl.listing.stly_occupancy), mkt: pick(pl.market.occupancy), adr: pick(pl.listing.adr), mpi: pick(pl.listing.mpi), pickup30: pl.listing.booking_pickup['-30'], stly_pickup30: pl.listing.stly_booking_pickup['-30'] } : null,
        market: mk ? mk.data : null, rp: rp ? rp.data : null,
        calendar: T.prices.slice(0, 100), prices_as_of: T.pricesAsOf,
        hospitable_calendar: C.buildHospitableCalendar({
          today,
          reservations: T.reservations,
          hospCal: T.snap.hospitable_calendar ? T.snap.hospitable_calendar.data : null,
          hospCalAsOf: T.snap.hospitable_calendar ? T.snap.hospitable_calendar.as_of : null,
          prices: T.prices,
        }),
        outlook: C.outlook(wx.om, wx.nws, peaks, today),
        weather_now: C.currentWeather(wx),
        traffic,
        demand: {
          trends,
          wiki: demandPublic ? demandPublic.wiki : null,
          tunnel: demandPublic ? demandPublic.tunnel : null,
          ski: demandPublic ? demandPublic.ski : null,
        },
        market_table: C.marketTable({ today, prices: T.prices, pricesAsOf: T.pricesAsOf, oldPrices: T.oldPrices, oldAsOf: T.oldAsOf, idx: T.idx, comps: T.comps, snaps: T.compSnaps }),
        excluded_comps: T.excludedComps || [],
        market_percentiles: C.marketPercentiles(T.plFeed, T.plFeedNights),
        channels: C.channelMix(T.idx, today), gaps: C.openGaps(T.prices, today),
        revops: {
          pickup: C.pickupVelocity(T.reservations, today),
          wknd_mid: C.weekendMidweekSplit(T.reservations, T.idx, T.prices, today, T.tenant.listing_start),
          gap_risk: C.gapRevenueAtRisk(T.prices, today),
          events: C.peakEventScorecard(T.idx, T.prices, T.plFeedNights, today),
          snow_pricing: null,
          midweek_filler: C.midweekFillerProgram({ prices: T.prices, today }),
          fees: { cleaning: 450, host_only: true, tax_pct: 12.275, comp_est_cleaning: 375, comp_est_guest_fee_pct: 14.2 },
        },
        business: {
          cancels: C.cancellationStats(T.reservations, T.idx, today),
          conversion: null,
        },
        pnl: C.pricingStrategyPnL({ idx: T.idx, prices: T.prices, today, listingStart: T.tenant.listing_start }),
      };
      out.revops.snow_pricing = C.snowpackDynamicPricing({ ski: out.demand.ski, outlook: out.outlook, traffic: out.traffic, prices: T.prices, plFeedNights: T.plFeedNights, today });
      out.business.conversion = C.conversionHealth(pl, out.rp, out.market_table);
      out.surgical_pricing = await syncPricingLearningLoop(env, { tid, today, T, out, ctx }).catch(() => null);
      let agentChoice = null;
      try {
        await ensurePricingTables(env);
        agentChoice = await env.DB.prepare('SELECT move_id, choice, edited_rate, at FROM agent_choices WHERE tenant_id=? AND run_date=?').bind(tid, today).first();
      } catch { /* the play still surfaces without a stored choice */ }
      const wknd = out.revops.wknd_mid && out.revops.wknd_mid.next60 && out.revops.wknd_mid.next60.wknd;
      const direct = out.channels && out.channels.share && out.channels.share.ytd && out.channels.share.ytd.direct;
      const trendRows = out.demand && out.demand.trends && out.demand.trends.summary;
      const pricedComps = (out.market_table || []).filter((r) => r.kind === 'comp' && !r.pending && (r.weekend != null || r.avg30 != null));
      const paidStays = (T.reservations || []).filter((r) => r.status === 'accepted' && r.revenue_cents > 0);
      out.agent = cockpitPolicy({
        plan: out.surgical_pricing && out.surgical_pricing.plan,
        learning: out.surgical_pricing && out.surgical_pricing.learning,
        gaps: out.gaps,
        wkndOcc: wknd ? wknd.occ : null,
        trends: out.demand && out.demand.trends,
        directShare: direct ? direct.rev_pct : null,
        choice: agentChoice,
        feeds: {
          hospitable: out.sources.hospitable.label === 'REAL' && T.resCount > 0,
          pricelabs_rates: Array.isArray(T.prices) && T.prices.length > 0,
          pricelabs_market: Array.isArray(T.plFeedNights) && T.plFeedNights.length > 0,
          weather: (out.outlook || []).some((d) => d && (d.hi != null || d.snow != null || d.txt)),
          comps: pricedComps.length > 0,
          trends: Array.isArray(trendRows) && trendRows.some((r) => Number.isFinite(Number(r.delta_pct))),
          bookings: paidStays.length > 0,
        },
      });
      const mp = flags.find((f) => /^minprice/.test(f.id)), mm = mp && /(\d+)% of the next (\d+) nights/.exec(mp.title || '');
      out.strategy = C.strategy({ pace: ds && !ds.stale ? ds.pace : null, floorShare: mm ? Number(mm[1]) : null, gaps: out.gaps, channels: out.channels, rp: out.rp, today });
      const directLy = out.channels && out.channels.share && out.channels.share.ly && out.channels.share.ly.direct;
      const split = out.revops && out.revops.wknd_mid && out.revops.wknd_mid.next60;
      out.brief = bookingsBrief({
        agent: out.agent,
        gaps: out.gaps,
        pace: ds && !ds.stale ? ds.pace : null,
        wknd: split && split.wknd,
        mid: split && split.mid,
        trend: out.agent && out.agent.trend,
        direct: direct ? direct.rev_pct : null,
        directLy: directLy ? directLy.rev_pct : null,
        stats: out.stats,
        snow: out.surgical_pricing && out.surgical_pricing.plan && out.surgical_pricing.plan.active_drivers
          ? out.surgical_pricing.plan.active_drivers.snow_10d_in
          : null,
        events: out.revops && out.revops.events,
        rp: out.rp,
        compGap: (() => {
          const rows = ((out.surgical_pricing && out.surgical_pricing.plan && out.surgical_pricing.plan.top_moves) || [])
            .filter((m) => Number(m.mkt_median) && Number(m.current_rate));
          if (!rows.length) return null;
          const avg = rows.reduce((s, m) => s + (m.current_rate - m.mkt_median) / m.mkt_median, 0) / rows.length;
          return Math.round(avg * 100);
        })(),
        feeds: {
          bookings: paidStays.length > 0,
        },
      });
      cache.set(key, out, 60e3); return out;
    });
  }
  let u = cache.get(`u:${tid}`);
  if (!u) {
    u = await once(`u:${tid}`, async () => {
      const v = await Promise.all([
        decisionsMap(env, tid),
        env.DB.prepare('SELECT id,category,title,impact,effort,status,author,label FROM ideas WHERE tenant_id=? ORDER BY id LIMIT 300').bind(tid).all(),
        env.DB.prepare('SELECT day,text,label FROM suggestions WHERE tenant_id=? ORDER BY day DESC LIMIT 1').bind(tid).first(),
      ]);
      cache.set(`u:${tid}`, v, 30e3); return v;
    });
  }
  const [fd, ideas, sug] = u;
  const flags = base.flags.map((f) => ({ ...f, decision: fd[f.id] || null }));
  const scored = ideas.results.map((i) => ({ ...i, score: Math.round(100 * i.impact / Math.max(1, i.effort)) / 100 })).sort((a, b) => b.score - a.score);
  return { ...base, flags, ideas: scored, suggestion: sug || null };
}
const pick = (o) => ({ 7: o['7'], 30: o['30'], 60: o['60'], 90: o['90'], ly: o['-360'], all: o['-999'] });

// ---------- self-recursive pricing ledger & learning loop ----------
let _pricingTablesReady = false;
async function ensurePricingTables(env) {
  if (_pricingTablesReady) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS pricing_recommendations (
      id TEXT NOT NULL, tenant_id TEXT NOT NULL, created_at TEXT NOT NULL, run_date TEXT NOT NULL, stay_date TEXT NOT NULL,
      strategy_tag TEXT NOT NULL, action TEXT NOT NULL, current_rate INTEGER NOT NULL, suggested_rate INTEGER NOT NULL,
      delta_pct REAL NOT NULL, floor_rate INTEGER NOT NULL, priority_score REAL NOT NULL, confidence REAL NOT NULL,
      event_signal TEXT, weather_signal TEXT, reasoning TEXT NOT NULL, inputs_json TEXT NOT NULL,
      scored_at TEXT, actual_booked INTEGER, actual_rate INTEGER, counterfactual_rate INTEGER,
      revenue_delta INTEGER, outcome_score REAL, outcome_label TEXT, outcome_note TEXT,
      PRIMARY KEY (tenant_id, run_date, stay_date)
    )`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_pr_tenant_stay ON pricing_recommendations (tenant_id, stay_date, scored_at)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS learning_weights (
      tenant_id TEXT NOT NULL, strategy_tag TEXT NOT NULL, label TEXT NOT NULL,
      scored_count INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0, misses INTEGER NOT NULL DEFAULT 0,
      avg_score REAL NOT NULL DEFAULT 0, hit_rate_pct REAL NOT NULL DEFAULT 50, weight_multiplier REAL NOT NULL DEFAULT 1.0,
      total_rev_delta INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, strategy_tag)
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS agent_choices (
      tenant_id TEXT NOT NULL, run_date TEXT NOT NULL, move_id TEXT NOT NULL, choice TEXT NOT NULL,
      edited_rate INTEGER, actor TEXT, at TEXT NOT NULL,
      PRIMARY KEY (tenant_id, run_date)
    )`),
  ]);
  _pricingTablesReady = true;
}

async function syncPricingLearningLoop(env, { tid, today, T, out, ctx = null }) {
  await ensurePricingTables(env);
  const nowIso = new Date().toISOString();

  // Parallel single-hop read of unscored, scored, weights count, and total count.
  const [unscoredR, allScoredR, existingW, totalLoggedRow] = await Promise.all([
    env.DB.prepare('SELECT run_date, stay_date, strategy_tag, action, current_rate, suggested_rate, floor_rate FROM pricing_recommendations WHERE tenant_id=? AND stay_date < ? AND scored_at IS NULL LIMIT 200').bind(tid, today).all(),
    env.DB.prepare(`SELECT stay_date, run_date, strategy_tag, action, current_rate, suggested_rate, actual_booked, actual_rate,
            counterfactual_rate, revenue_delta, outcome_score, outcome_label, outcome_note, event_signal
     FROM pricing_recommendations WHERE tenant_id=? AND scored_at IS NOT NULL ORDER BY stay_date DESC LIMIT 365`).bind(tid).all(),
    env.DB.prepare('SELECT COUNT(*) c FROM learning_weights WHERE tenant_id=?').bind(tid).first(),
    env.DB.prepare('SELECT COUNT(*) c FROM pricing_recommendations WHERE tenant_id=?').bind(tid).first(),
  ]);

  let scoredRows = allScoredR.results || [];
  let weightsDirty = false;
  const bgBatches = [];

  // 1. Bootstrap Day-1 historical calibration only if zero scored rows exist yet
  if (!scoredRows.length) {
    const calRows = C.buildHistoricalCalibration({ today, idx: T.idx, prices: T.prices, lookbackDays: 30 });
    if (calRows.length) {
      const insCal = env.DB.prepare(`INSERT OR IGNORE INTO pricing_recommendations (
        id, tenant_id, created_at, run_date, stay_date, strategy_tag, action, current_rate, suggested_rate,
        delta_pct, floor_rate, priority_score, confidence, event_signal, weather_signal, reasoning, inputs_json,
        scored_at, actual_booked, actual_rate, counterfactual_rate, revenue_delta, outcome_score, outcome_label, outcome_note
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      bgBatches.push(calRows.map((r) => insCal.bind(
        r.id, tid, nowIso, r.run_date, r.stay_date, r.strategy_tag, r.action, r.current_rate, r.suggested_rate,
        r.delta_pct, r.floor_rate, r.priority_score, r.confidence, r.event_signal, r.weather_signal, r.reasoning, r.inputs_json,
        nowIso, r.actual_booked, r.actual_rate, r.counterfactual_rate, r.revenue_delta, r.outcome_score, r.outcome_label, r.outcome_note
      )));
      scoredRows = calRows.map((r) => ({ ...r, stay_date: r.stay_date, run_date: r.run_date }));
      weightsDirty = true;
    }
  }

  // 2. Auto-score any past logged recommendations whose stay_date has now passed (< today)
  const unscored = unscoredR.results || [];
  if (unscored.length) {
    const upd = env.DB.prepare(`UPDATE pricing_recommendations SET
      scored_at=?, actual_booked=?, actual_rate=?, counterfactual_rate=?, revenue_delta=?, outcome_score=?, outcome_label=?, outcome_note=?
      WHERE tenant_id=? AND run_date=? AND stay_date=?`);
    const stmts = [];
    const newlyScored = [];
    for (const rec of unscored) {
      const sc = C.scoreRecommendation(rec, T.idx);
      stmts.push(upd.bind(
        nowIso, sc.actual_booked, sc.actual_rate, sc.counterfactual_rate, sc.revenue_delta,
        sc.outcome_score, sc.outcome_label, sc.outcome_note, tid, rec.run_date, rec.stay_date
      ));
      newlyScored.push({ ...rec, ...sc });
    }
    bgBatches.push(stmts);
    scoredRows = [...newlyScored, ...scoredRows];
    weightsDirty = true;
  }

  // 3. Recompute learning weights in memory; persist in background when weights changed
  const weightsMap = C.computeLearningWeights(scoredRows);
  if (weightsDirty || !existingW || !existingW.c) {
    const upW = env.DB.prepare(`INSERT OR REPLACE INTO learning_weights (
      tenant_id, strategy_tag, label, scored_count, wins, misses, avg_score, hit_rate_pct, weight_multiplier, total_rev_delta, updated_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
    bgBatches.push(Object.values(weightsMap).map((w) => upW.bind(
      tid, w.strategy_tag, w.label, w.scored_count, w.wins, w.misses, w.avg_score, w.hit_rate_pct, w.weight_multiplier, w.total_rev_delta, nowIso
    )));
  }

  // 4. Run surgical forward-looking pricing engine weighted by live learned weights (ZERO RevenuePulse input)
  const plan = C.surgicalPricingEngine({
    today,
    reservations: T.reservations,
    idx: T.idx,
    prices: T.prices,
    plFeedNights: T.plFeedNights,
    marketTable: out.market_table,
    outlook: out.outlook,
    ski: out.demand ? out.demand.ski : null,
    traffic: out.traffic,
    learnedWeights: weightsMap,
    horizonDays: 45,
  });

  // 5. Log today's ranked recommendations into D1 (deferred off critical read path via ctx.waitUntil)
  const toLog = plan.recommendations.slice(0, 15);
  if (toLog.length) {
    const logStmt = env.DB.prepare(`INSERT INTO pricing_recommendations (
      id, tenant_id, created_at, run_date, stay_date, strategy_tag, action, current_rate, suggested_rate,
      delta_pct, floor_rate, priority_score, confidence, event_signal, weather_signal, reasoning, inputs_json
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(tenant_id, run_date, stay_date) DO UPDATE SET
      created_at=excluded.created_at, strategy_tag=excluded.strategy_tag, action=excluded.action,
      current_rate=excluded.current_rate, suggested_rate=excluded.suggested_rate, delta_pct=excluded.delta_pct,
      priority_score=excluded.priority_score, confidence=excluded.confidence, event_signal=excluded.event_signal,
      weather_signal=excluded.weather_signal, reasoning=excluded.reasoning, inputs_json=excluded.inputs_json
    WHERE scored_at IS NULL`);
    bgBatches.push(toLog.map((r) => logStmt.bind(
      `rec-${today}-${r.stay_date}`, tid, nowIso, today, r.stay_date, r.strategy_tag, r.action,
      r.current_rate, r.suggested_rate, r.delta_pct, r.floor_rate, r.priority_score, r.confidence,
      r.event_signal, r.weather_signal, r.reasoning, JSON.stringify(r.inputs)
    )));
  }

  if (bgBatches.length) {
    const flushWrites = async () => { for (const stmts of bgBatches) if (stmts.length) await env.DB.batch(stmts); };
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(flushWrites().catch(() => {}));
    else await flushWrites();
  }

  const totalScored = scoredRows.length;
  const wins = scoredRows.filter((r) => r.outcome_label === 'win').length;
  const misses = scoredRows.filter((r) => r.outcome_label === 'miss').length;
  const partials = totalScored - wins - misses;
  const overallHitPct = totalScored ? Math.round(100 * (wins + 0.5 * partials) / totalScored) : null;
  const totalRevDelta = scoredRows.reduce((s, r) => s + Math.round(Number(r.revenue_delta || 0)), 0);

  return {
    plan: {
      today: plan.today,
      floor: plan.floor,
      horizon_days: plan.horizon_days,
      open_nights_scanned: plan.open_nights_scanned,
      actionable_count: plan.actionable_count,
      raise_count: plan.raise_count,
      lower_count: plan.lower_count,
      lead_profile: plan.lead_profile,
      active_drivers: plan.active_drivers,
      top_moves: plan.top_moves,
      nights: (plan.recommendations || []).map((r) => ({
        d: r.stay_date, a: r.action, t: r.strategy_tag, lead: r.lead_days,
        rate: r.current_rate, sug: r.suggested_rate, wknd: !!(r.inputs && r.inputs.is_wknd),
        hit: r.strategy_hit_rate, n: r.strategy_scored, label: r.date_label,
      })),
    },
    learning: {
      total_logged: totalLoggedRow ? totalLoggedRow.c : toLog.length,
      total_scored: totalScored,
      wins,
      partials,
      misses,
      overall_hit_rate_pct: overallHitPct,
      total_rev_delta: totalRevDelta,
      weights: Object.values(weightsMap).sort((a, b) => b.weight_multiplier - a.weight_multiplier || b.scored_count - a.scored_count),
      recent_scored: scoredRows.slice(0, 6),
    },
  };
}

// ---------- router ----------
async function body(req) { const t = await req.text(); if (t.length > 4000) throw Object.assign(new Error('too large'), { status: 413 }); try { return JSON.parse(t || '{}'); } catch { throw Object.assign(new Error('bad json'), { status: 400 }); } }

async function api(req, env, ctx, url, s) {
  const p = url.pathname, m = req.method, tid = s.tenant;
  if (p === '/api/bundle' && m === 'GET') {
    const t0 = Date.now();
    const b = await bundle(env, s, ctx, url);
    return b ? json(b, 200, { 'server-timing': `bundle;dur=${Date.now() - t0}` }) : err(404, 'tenant not found');
  }
  if (p === '/api/quote' && m === 'GET') {
    const checkin = url.searchParams.get('checkin') || '';
    const checkout = url.searchParams.get('checkout') || '';
    const ymdRe = /^\d{4}-\d{2}-\d{2}$/;
    const readGuest = (name, fb) => {
      const raw = url.searchParams.get(name);
      if (raw == null || raw === '' || !Number.isFinite(Number(raw))) return fb;
      return Math.max(0, Math.floor(Number(raw)));
    };
    const adults = readGuest('adults', 2);
    const children = readGuest('children', 0);
    if (!ymdRe.test(checkin) || !ymdRe.test(checkout) || checkout <= checkin) return json({ ok: false, error: 'invalid_dates' }, 400);
    if (adults < 1 || children < 0 || adults + children > 8) return json({ ok: false, error: 'invalid_guests' }, 400);
    let res;
    try {
      res = await fetchHospitableLiveQuote({ checkin, checkout, adults, children });
    } catch {
      return json({ ok: false, error: 'quote_unavailable' }, 503);
    }
    if (!res.ok || !res.body) {
      const unavail = res.status === 400 || res.status === 409 || res.status === 422;
      const msg = (res.body && (res.body.message || (res.body.errors && res.body.errors[0] && res.body.errors[0].message))) || '';
      return json({ ok: false, error: unavail ? 'dates_unavailable' : 'quote_unavailable', message: msg }, unavail ? 409 : 503);
    }
    const view = C.hospitableQuoteView(res.body, { checkin, checkout, adults, children });
    if (!view || !C.quoteAddsUp(view)) return json({ ok: false, error: 'quote_mismatch' }, 502);
    const checkoutUrl = `https://booking.hospitable.com/book/74e2ebe3/1419246/${encodeURIComponent(view.quote_id)}?theme=boutique`;
    return json({ ok: true, quote: view, checkout_url: checkoutUrl }, 200);
  }
  if (p === '/api/pricing-log' && m === 'GET') {
    await ensurePricingTables(env);
    const [recs, weights] = await Promise.all([
      env.DB.prepare('SELECT id,created_at,run_date,stay_date,strategy_tag,action,current_rate,suggested_rate,delta_pct,priority_score,confidence,event_signal,weather_signal,reasoning,scored_at,actual_booked,actual_rate,counterfactual_rate,revenue_delta,outcome_score,outcome_label,outcome_note FROM pricing_recommendations WHERE tenant_id=? ORDER BY stay_date DESC, run_date DESC LIMIT 120').bind(tid).all(),
      env.DB.prepare('SELECT strategy_tag,label,scored_count,wins,misses,avg_score,hit_rate_pct,weight_multiplier,total_rev_delta,updated_at FROM learning_weights WHERE tenant_id=? ORDER BY weight_multiplier DESC').bind(tid).all(),
    ]);
    return json({ ok: true, tenant: tid, weights: weights.results || [], recommendations: recs.results || [] });
  }
  if (p === '/api/refresh' && m === 'POST') {
    if (!writeAllowed(tid)) return err(429, 'too many refreshes; wait a minute');
    const b = await body(req);
    const T = await loadTenant(env, tid, null); if (!T) return err(404, 'tenant not found');
    const today = env.TODAY_OVERRIDE || C.todayDenver();
    const want = String(b.feed || 'all');
    const res = {};
    const run = async (k, fn) => { try { res[k] = await fn(); } catch (e) { res[k] = { error: e.message || 'failed' }; } };
    const jobs = [];
    if (want === 'all' || want === 'traffic') jobs.push(run('traffic', () => getTraffic(env, T.tenant, T.snap, true).then((d) => ({ ok: !!d, cotrip_live: !!(d && d.cotrip_live), i70_incidents: d?.i70?.incidents?.length || 0, us285_incidents: d?.us285?.incidents?.length || 0 }))));
    if (want === 'all' || want === 'pricelabs') jobs.push(run('pricelabs', () => maybeRefreshPriceLabs(env, T.tenant, T.snap, today, true)));
    if (want === 'all' || want === 'hospitable') jobs.push(run('hospitable', () => maybeRefreshHospitable(env, T.tenant, T.snap, true)));
    if (want === 'all' || want === 'demand') jobs.push(run('demand', async () => ({ trends: !!(await getTrends(env, T.tenant, T.snap, true)), public: !!(await getDemandPublic(env, T.tenant, T.snap, today, true)) })));
    if (want === 'apify') jobs.push(run('apify', () => maybeRefreshApifyComps(env, T.tenant, T.comps, T.snap, today, true)));
    else if (want === 'all' && ctx) { ctx.waitUntil(maybeRefreshApifyComps(env, T.tenant, T.comps, T.snap, today, true).catch(() => {})); res.apify = { queued: true }; }
    await Promise.all(jobs);
    cache.del(`t:${tid}`); cache.del(`b:${tid}`);
    return json({ ok: true, results: res });
  }
  if (p === '/api/stats' && m === 'GET') {
    const T = await loadTenant(env, tid, ctx); if (!T) return err(404, 'tenant not found');
    const today = env.TODAY_OVERRIDE || C.todayDenver();
    const r = C.normRange(url.searchParams.get('from'), url.searchParams.get('to'), `${today.slice(0, 4)}-01-01`, today);
    return json(C.statsBlock(T.idx, today, T.tenant.listing_start, r).range);
  }
  if (p === '/api/valuation' && m === 'GET') {
    const T = await loadTenant(env, tid, ctx); const today = env.TODAY_OVERRIDE || C.todayDenver();
    const pr = C.proof(T.idx, today, T.tenant.listing_start);
    return json(C.valuation(pr.t12.revenue, url.searchParams.get('expense') ?? 45, url.searchParams.get('multiple') ?? 3.5));
  }
  if (p === '/api/underwrite' && m === 'GET') {
    const q = Object.fromEntries(url.searchParams);
    const subj = C.normSubject({ ...q, sauna: q.sauna === '1', hot_tub: q.hot_tub === '1', game_room: q.game_room === '1' });
    return json(C.underwrite(subj, await topComps(env, tid, subj), Number(q.expense) || 45));
  }
  if (p === '/api/comps' && m === 'GET') {
    const T = await loadTenant(env, tid, ctx); const t = T.tenant;
    const am = JSON.parse(t.amenities || '[]');
    return json(await topComps(env, tid, C.normSubject({ beds: t.beds, baths: t.baths, sqft: t.sqft, sleeps: t.sleeps, sauna: am.includes('sauna'), hot_tub: am.includes('hot tub'), game_room: am.includes('game room') })));
  }
  if (p === '/api/agent-chat' && m === 'POST') {
    const b = await body(req);
    const question = String(b.question || '').trim().slice(0, 800);
    if (!question) return err(400, 'need a question');
    if (!writeAllowed(tid)) return err(429, 'slow down, a few writes a minute');
    const data = await bundle(env, s, ctx, url);
    const packet = chatPacket(data);
    const history = Array.isArray(b.history) ? b.history.slice(-6).map((turn) => ({
      role: turn && turn.role === 'assistant' ? 'assistant' : 'user',
      content: String(turn && turn.content || '').slice(0, 800),
    })).filter((turn) => turn.content) : [];
    // GEMINI_API_KEY is a Worker secret. Leave it empty until it is stored.
    // GEMINI_MODEL is optional and overrides the default model. Neither needs a code change.
    const geminiKey = env.GEMINI_API_KEY || '';
    const answered = await answerQuestion({
      packet, question, history,
      gemini: geminiKey ? (args) => callGemini({
        apiKey: geminiKey,
        model: env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
        ...args,
      }) : null,
    });
    return json({
      ok: true,
      reply: answered.reply,
      mode: answered.mode,
      provider: answered.provider,
      ready: answered.ready,
      external_change: false,
    });
  }
  if (p === '/api/agent' && m === 'POST') {
    const b = await body(req);
    const choice = String(b.choice || '');
    if (!isMoveId(b.move_id) || !['approve', 'edit', 'reject'].includes(choice)) return err(400, 'need a play and approve, edit, or reject');
    let edited = null;
    if (choice === 'edit') {
      edited = Math.round(Number(b.edited_rate));
      if (!(edited >= 50 && edited <= 8000)) return err(400, 'edited rate must be between 50 and 8000');
    }
    if (!writeAllowed(tid)) return err(429, 'too many changes; slow down');
    const today = env.TODAY_OVERRIDE || C.todayDenver();
    const at = new Date().toISOString();
    await ensurePricingTables(env);
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO agent_choices (tenant_id, run_date, move_id, choice, edited_rate, actor, at)
        VALUES (?,?,?,?,?,?,?)
        ON CONFLICT(tenant_id, run_date) DO UPDATE SET
          move_id=excluded.move_id, choice=excluded.choice, edited_rate=excluded.edited_rate, actor=excluded.actor, at=excluded.at`)
        .bind(tid, today, b.move_id, choice, edited, s.actor, at),
      env.DB.prepare('INSERT INTO decisions (tenant_id,kind,ref,action,actor,at) VALUES (?,?,?,?,?,?)')
        .bind(tid, 'agent', b.move_id, choice, s.actor, at.slice(0, 19).replace('T', ' ')),
    ]);
    cache.del(`b:${tid}`);
    cache.del(`u:${tid}`);
    return json({ ok: true, logged: true, external_change: false });
  }
  const fm = p.match(/^\/api\/flags\/([a-z0-9-]{1,60})$/);
  if (fm && m === 'POST') {
    const b = await body(req); if (!['approve', 'dismiss'].includes(b.action)) return err(400, 'action must be approve or dismiss');
    if (!writeAllowed(tid)) return err(429, 'too many changes; slow down');
    // LOCAL LOG ONLY. Nothing is sent to PriceLabs, Hospitable or Airbnb.
    const at = new Date().toISOString().slice(0, 19).replace('T', ' ');
    await env.DB.batch([
      env.DB.prepare('INSERT INTO decisions (tenant_id,kind,ref,action,actor,at) VALUES (?,?,?,?,?,?)').bind(tid, 'flag', fm[1], b.action, s.actor, at),
      env.DB.prepare('INSERT OR REPLACE INTO flag_state (tenant_id,ref,action,at) VALUES (?,?,?,?)').bind(tid, fm[1], b.action, at)]);
    cache.del(`u:${tid}`); return json({ ok: true, logged: true, external_change: false });
  }
  if (p === '/api/ideas' && m === 'POST') {
    const b = await body(req); if (!writeAllowed(tid)) return err(429, 'too many changes; slow down');
    const cat = String(b.category || ''), title = String(b.title || '').trim().slice(0, 200);
    const imp = Math.round(Number(b.impact)), eff = Math.round(Number(b.effort));
    if (!['marketing', 'paid ads', 'instagram', 'other'].includes(cat) || !title || !(imp >= 1 && imp <= 5) || !(eff >= 1 && eff <= 5)) return err(400, 'need category, title, impact 1-5, effort 1-5');
    const n = await env.DB.prepare('SELECT COUNT(*) c FROM ideas WHERE tenant_id=?').bind(tid).first();
    if (n.c >= 300) return err(429, 'idea limit reached for this tenant');
    const author = ['Oliver', 'Kristine'].includes(b.author) ? b.author : 'shared';
    await env.DB.prepare('INSERT INTO ideas (tenant_id,category,title,impact,effort,status,author,label) VALUES (?,?,?,?,?,?,?,?)').bind(tid, cat, title, imp, eff, 'new', author, 'IDEA').run();
    cache.del(`u:${tid}`); return json({ ok: true });
  }
  const im = p.match(/^\/api\/ideas\/(\d{1,9})$/);
  if (im && m === 'POST') {
    const b = await body(req); if (!['try', 'later', 'no'].includes(b.status)) return err(400, 'status must be try, later or no');
    if (!writeAllowed(tid)) return err(429, 'too many changes; slow down');
    const r = await env.DB.prepare('UPDATE ideas SET status=? WHERE id=? AND tenant_id=?').bind(b.status, Number(im[1]), tid).run();
    if (!r.meta.changes) return err(404, 'not found');
    await env.DB.prepare('INSERT INTO decisions (tenant_id,kind,ref,action,actor) VALUES (?,?,?,?,?)').bind(tid, 'idea', im[1], b.status, s.actor).run();
    cache.del(`u:${tid}`); return json({ ok: true });
  }
  if (p === '/api/logout' && m === 'POST') return json({ ok: true }, 200, { 'set-cookie': 'bh=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict' });
  return err(404, 'not found');
}

const WIN = 10 * 60e3, MAX_IP = 10, MAX_TENANT = 30;
async function throttled(env, keys) {
  const now = Date.now();
  const r = await env.DB.prepare(`SELECT key,count FROM login_attempts WHERE key IN (${keys.map(() => '?').join(',')}) AND window_start > ?`).bind(...keys, now - WIN).all();
  const m = Object.fromEntries(r.results.map((x) => [x.key, x.count]));
  return (m[keys[0]] || 0) >= MAX_IP || (m[keys[1]] || 0) >= MAX_TENANT;
}
async function recordFail(env, keys) {
  const now = Date.now();
  await env.DB.batch(keys.map((k) => env.DB.prepare('INSERT INTO login_attempts (key,window_start,count) VALUES (?1,?2,1) ON CONFLICT(key) DO UPDATE SET count = CASE WHEN window_start > ?3 THEN count + 1 ELSE 1 END, window_start = CASE WHEN window_start > ?3 THEN window_start ELSE ?2 END').bind(k, now, now - WIN)));
}
// IPv6 clients often rotate within a /48 (seen live: one box rotated across 2a04:4e41:80::/48), so throttle v6 by /48.
function ipKey(ip) { if (!ip.includes(':')) return ip; const h = ip.split('::')[0].split(':'); return h.slice(0, 3).join(':') + '::/48'; }
const OK_COOKIE = async (env, tid) => ({ 'set-cookie': `bh=${await makeSession(env, tid)}; Path=/; Max-Age=${SESSION_DAYS * 86400}; HttpOnly; Secure; SameSite=Strict` });
const tenantOf = (b) => (/^[a-z0-9-]{1,40}$/.test(b.tenant || '') ? b.tenant : 'breckhaus');
const emailMatches = (env, e) => { const want = (env.SHARED_LOGIN_EMAIL || '').toLowerCase(); return !!want && typeof e === 'string' && e.trim().toLowerCase() === want; };
async function authState(env) {
  const t = await env.DB.prepare('SELECT password_hash FROM tenants WHERE id=?').bind('breckhaus').first();
  return json({ setup_required: !(t && t.password_hash) });
}
async function login(req, env) {
  const ip = ipKey(req.headers.get('cf-connecting-ip') || 'local');
  const b = await body(req);
  const tid = tenantOf(b);
  const keys = [`ip:${ip}`, `tenant:${tid}`];
  if (await throttled(env, keys)) return err(429, 'too many attempts; wait 10 minutes');
  if (!env.SESSION_SECRET) return err(503, 'login not configured');
  const t = await env.DB.prepare('SELECT id,password_hash FROM tenants WHERE id=?').bind(tid).first();
  // No stored hash: the env secret is deliberately NOT accepted. The owner must create a password first.
  if (t && !t.password_hash) return json({ setup_required: true, error: 'password setup required' }, 409);
  const ok = !!t && emailMatches(env, b.email) && typeof b.password === 'string' && b.password.length <= 1024 && await verifyPassword(b.password, t.password_hash);
  if (!ok) { await recordFail(env, keys); return err(401, 'wrong password'); }
  return json({ ok: true }, 200, await OK_COOKIE(env, t.id));
}
// One-time owner password creation. Works only while no hash exists; atomic UPDATE ... WHERE password_hash IS NULL.
async function setupPassword(req, env) {
  const ip = ipKey(req.headers.get('cf-connecting-ip') || 'local');
  const b = await body(req);
  const tid = tenantOf(b);
  const keys = [`ip:${ip}`, `tenant:${tid}`];
  if (await throttled(env, keys)) return err(429, 'too many attempts; wait 10 minutes');
  if (!env.SESSION_SECRET) return err(503, 'login not configured');
  const t = await env.DB.prepare('SELECT id,password_hash FROM tenants WHERE id=?').bind(tid).first();
  if (!t) { await recordFail(env, keys); return err(401, 'not allowed'); }
  if (t.password_hash) return err(409, 'password already set');
  if (!emailMatches(env, b.email)) { await recordFail(env, keys); return err(401, 'email not recognised'); }
  if (typeof b.password !== 'string' || b.password.length < 12 || b.password.length > 1024) return err(400, 'password must be at least 12 characters');
  if (typeof b.confirm !== 'string' || b.confirm !== b.password) return err(400, 'passwords do not match');
  const hash = await hashPassword(b.password);
  const r = await env.DB.prepare('UPDATE tenants SET password_hash=?, password_set_at=? WHERE id=? AND password_hash IS NULL').bind(hash, Date.now(), t.id).run();
  if (!r.meta.changes) return err(409, 'password already set');
  pwState.del(t.id);
  return json({ ok: true }, 200, await OK_COOKIE(env, t.id));
}
// Replace the breckhaus passcode. No email is sent. The shared sign-in email is required.
// Uses the same IP and tenant lockout keys as sign-in, and does not clear them.
async function resetPassword(req, env) {
  const ip = ipKey(req.headers.get('cf-connecting-ip') || 'local');
  const b = await body(req);
  const tid = 'breckhaus';
  const keys = [`ip:${ip}`, `tenant:${tid}`];
  if (await throttled(env, keys)) return err(429, 'too many attempts; wait 10 minutes');
  if (!env.SESSION_SECRET) return err(503, 'login not configured');
  const t = await env.DB.prepare('SELECT id,password_hash FROM tenants WHERE id=?').bind(tid).first();
  if (!t) { await recordFail(env, keys); return err(401, 'not allowed'); }
  if (!t.password_hash) return json({ setup_required: true, error: 'password setup required' }, 409);
  if (!emailMatches(env, b.email)) { await recordFail(env, keys); return err(401, 'email not recognised'); }
  if (typeof b.password !== 'string' || b.password.length < 12 || b.password.length > 1024) return err(400, 'password must be at least 12 characters');
  if (typeof b.confirm !== 'string' || b.confirm !== b.password) return err(400, 'passwords do not match');
  const hash = await hashPassword(b.password);
  const r = await env.DB.prepare('UPDATE tenants SET password_hash=?, password_set_at=? WHERE id=? AND password_hash IS NOT NULL').bind(hash, Date.now(), tid).run();
  if (!r.meta.changes) return err(409, 'password setup required');
  pwState.del(tid);
  return json({ ok: true }, 200, await OK_COOKIE(env, tid));
}

function bearerToken(req) {
  const h = req.headers.get('authorization') || '';
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

function mergeNumMap(prev, incoming, fallbackKey = 'me') {
  const base = prev && typeof prev === 'object' && !Array.isArray(prev) ? { ...prev } : {};
  if (typeof incoming === 'number' && Number.isFinite(incoming)) {
    base[fallbackKey] = incoming;
    return base;
  }
  if (incoming && typeof incoming === 'object' && !Array.isArray(incoming)) {
    for (const [k, v] of Object.entries(incoming)) {
      if (typeof v === 'number' && Number.isFinite(v)) base[k] = v;
      else if (typeof v === 'string' && v.trim() && v.length <= 60) base[k] = v.trim();
    }
    return base;
  }
  return base;
}

async function botIngest(req, env) {
  const tok = bearerToken(req);
  if (!tok || !env.BOT_INGEST_TOKEN || !safeEq(tok, env.BOT_INGEST_TOKEN)) return err(401, 'unauthorized');
  const raw = await req.text();
  if (raw.length > 65536) return err(413, 'payload too large');
  let b;
  try { b = JSON.parse(raw || '{}'); } catch { return err(400, 'invalid json'); }
  if (!b || typeof b !== 'object' || Array.isArray(b)) return err(400, 'json object required');

  const knownKeys = ['adr', 'occ', 'occupancy', 'revpar', 'booked60', 'booked90', 'pace', 'holidays', 'moves', 'ranked_moves', 'pricing_moves', 'pickup', 'lead_days', 'summary', 'notes', 'sauna', 'game_room', 'core_comps', 'wide_3br', 'wide_4br'];
  const presentKeys = knownKeys.filter((k) => b[k] !== undefined && b[k] !== null);
  if (!presentKeys.length) return err(400, 'missing pricing summary fields');

  const tid = tenantOf(b);
  const tenant = await env.DB.prepare('SELECT id FROM tenants WHERE id=?').bind(tid).first();
  if (!tenant) return err(404, 'tenant not found');

  const existing = await env.DB.prepare("SELECT json FROM snapshots WHERE tenant_id=? AND source='revenue_pulse'").bind(tid).first();
  let prev = {};
  if (existing && existing.json) {
    try { prev = JSON.parse(existing.json) || {}; } catch { prev = {}; }
  }

  const next = { ...prev };
  if (b.adr !== undefined) next.adr = mergeNumMap(prev.adr, b.adr, 'me');
  const occIn = b.occ !== undefined ? b.occ : b.occupancy;
  if (occIn !== undefined) next.occ = mergeNumMap(prev.occ, occIn, 'me');
  if (b.revpar !== undefined) next.revpar = mergeNumMap(prev.revpar, b.revpar, 'me');
  if (b.booked60 !== undefined) next.booked60 = mergeNumMap(prev.booked60, b.booked60, 'me');
  if (b.booked90 !== undefined) next.booked90 = mergeNumMap(prev.booked90, b.booked90, 'me');
  if (b.lead_days !== undefined) next.lead_days = mergeNumMap(prev.lead_days, b.lead_days, 'me');

  if (b.pace !== undefined) {
    if (b.pace && typeof b.pace === 'object' && !Array.isArray(b.pace)) {
      next.pace = b.pace;
      if (b.pace.booked60 !== undefined && b.booked60 === undefined) next.booked60 = mergeNumMap(next.booked60, b.pace.booked60, 'me');
      if (b.pace.booked90 !== undefined && b.booked90 === undefined) next.booked90 = mergeNumMap(next.booked90, b.pace.booked90, 'me');
    } else if (typeof b.pace === 'string' || typeof b.pace === 'number') {
      next.pace = b.pace;
    }
  }

  if (Array.isArray(b.holidays)) {
    next.holidays = b.holidays.slice(0, 30).filter((h) => h && typeof h === 'object').map((h) => {
      const item = { name: String(h.name || '').slice(0, 100) };
      if (typeof h.avg === 'number' && Number.isFinite(h.avg)) item.avg = h.avg;
      if (typeof h.note === 'string' && h.note.trim()) item.note = h.note.trim().slice(0, 240);
      return item;
    }).filter((h) => h.name);
  }

  const movesIn = Array.isArray(b.moves) ? b.moves : Array.isArray(b.ranked_moves) ? b.ranked_moves : Array.isArray(b.pricing_moves) ? b.pricing_moves : null;
  if (movesIn) {
    next.moves = movesIn.slice(0, 30).map((m, i) => {
      if (typeof m === 'string') return { rank: i + 1, action: m.slice(0, 400) };
      if (!m || typeof m !== 'object') return null;
      const item = {};
      if (typeof m.rank === 'number' && Number.isFinite(m.rank)) item.rank = m.rank; else item.rank = i + 1;
      for (const k of ['signal', 'move', 'action', 'window', 'owner', 'impact', 'difficulty', 'label', 'note']) {
        if (typeof m[k] === 'string' && m[k].trim()) item[k] = m[k].trim().slice(0, 400);
      }
      for (const k of ['current_rate', 'suggested_rate', 'delta_pct']) {
        if (typeof m[k] === 'number' && Number.isFinite(m[k])) item[k] = m[k];
      }
      return item;
    }).filter(Boolean);
  }

  for (const k of ['pickup', 'summary', 'notes', 'sauna', 'game_room']) {
    if (typeof b[k] === 'string' && b[k].trim()) next[k] = b[k].trim().slice(0, 1000);
  }
  for (const k of ['core_comps', 'wide_3br', 'wide_4br']) {
    if (typeof b[k] === 'number' && Number.isFinite(b[k])) next[k] = b[k];
  }
  next.bot = typeof b.bot === 'string' && b.bot.trim() ? b.bot.trim().slice(0, 60) : 'revenue_pulse';

  const asOf = (typeof b.as_of === 'string' && b.as_of.trim() && !Number.isNaN(Date.parse(b.as_of))) ? b.as_of.trim() : new Date().toISOString();
  next.ingested_at = new Date().toISOString();

  await env.DB.prepare('INSERT OR REPLACE INTO snapshots (tenant_id,source,as_of,label,json) VALUES (?,?,?,?,?)')
    .bind(tid, 'revenue_pulse', asOf, 'REAL', JSON.stringify(next)).run();
  cache.del(`t:${tid}`);
  cache.del(`b:${tid}`);
  return json({
    ok: true,
    tenant: tid,
    source: 'revenue_pulse',
    as_of: asOf,
    stored_fields: presentKeys,
    moves_count: Array.isArray(next.moves) ? next.moves.length : 0,
  });
}

const SEC = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'" };
function secure(res) { const r = new Response(res.body, res); for (const [k, v] of Object.entries(SEC)) r.headers.set(k, v); return r; }

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    try {
      if (req.method === 'POST') { const o = req.headers.get('origin'); if (o && o !== url.origin) return secure(err(403, 'cross-origin request blocked')); }
      if (url.pathname === '/api/health') return secure(json({ ok: true }));
      if (url.pathname === '/api/bot-ingest') return secure(req.method === 'POST' ? await botIngest(req, env) : err(405, 'method not allowed'));
      if (url.pathname === '/api/login' && req.method === 'POST') return secure(await login(req, env));
      if (url.pathname === '/api/setup-password' && req.method === 'POST') return secure(await setupPassword(req, env));
      if (url.pathname === '/api/reset-password' && req.method === 'POST') return secure(await resetPassword(req, env));
      if (url.pathname === '/api/auth-state' && req.method === 'GET') return secure(await authState(env));
      if (PUBLIC.has(url.pathname) || url.pathname.startsWith('/icons/')) return secure(await env.ASSETS.fetch(req));
      const s = await readSession(env, req);
      if (url.pathname.startsWith('/api/')) return secure(s ? await api(req, env, ctx, url, s) : err(401, 'login required'));
      if (!s) return secure(Response.redirect(`${url.origin}/login`, 302));
      const secMatch = /^\/(top|calendar|pricing|pace|market|outlook|ideas)\/?$/.exec(url.pathname);
      if (secMatch) return secure(Response.redirect(`${url.origin}/#${secMatch[1]}`, 302));
      const res = await env.ASSETS.fetch(req);
      if (res.status === 304) return secure(res);
      const r = new Response(res.body, res);
      if (!r.headers.get('cache-control')) r.headers.set('cache-control', 'no-store');
      return secure(r);
    } catch (e) {
      return secure(err(e.status || 500, e.status ? e.message : 'server error'));
    }
  },
  async scheduled(event, env, ctx) {
    const today = env.TODAY_OVERRIDE || C.todayDenver();
    const runAll = async () => {
      const rows = await env.DB.prepare('SELECT id FROM tenants LIMIT 20').all().then((r) => r.results).catch(() => [{ id: 'breckhaus' }]);
      for (const row of rows) {
        const T = await loadTenant(env, row.id, null);
        if (!T) continue;
        const out = {};
        const step = async (k, fn) => { try { out[k] = await fn(); } catch (e) { out[k] = { error: e?.message || 'failed' }; } };
        await Promise.all([
          step('hospitable', () => maybeRefreshHospitable(env, T.tenant, T.snap, true)),
          step('pricelabs', () => maybeRefreshPriceLabs(env, T.tenant, T.snap, today, true)),
          step('trends', () => getTrends(env, T.tenant, T.snap, true).then((d) => ({ ok: !!d }))),
          step('demand_public', () => getDemandPublic(env, T.tenant, T.snap, today, true).then((d) => ({ ok: !!d }))),
          step('traffic', () => getTraffic(env, T.tenant, T.snap, true).then((d) => ({ ok: !!d, cotrip_live: !!(d && d.cotrip_live) }))),
          step('apify', () => maybeRefreshApifyComps(env, T.tenant, T.comps, T.snap, today, true)),
        ]);
        // Reload fresh tenant state after upstream syncs, then score past nights + update recursive weights + log today's moves
        cache.del(`t:${T.tenant.id}`); cache.del(`b:${T.tenant.id}`);
        await step('pricing_loop', async () => {
          const freshT = await loadTenant(env, row.id, null);
          if (!freshT) return { ok: false };
          const [wx, traffic, demandPublic] = await Promise.all([
            getWeather(env, today, freshT.tenant, freshT.snap, true),
            getTraffic(env, freshT.tenant, freshT.snap),
            getDemandPublic(env, freshT.tenant, freshT.snap, today),
          ]);
          const mk = freshT.snap.pricelabs_market;
          const peaks = mk ? mk.data.occ_peaks.map((p) => ({ date: p.date, what: `market occupancy ${p.occupancy}%` })) : [];
          const outMock = {
            market_table: C.marketTable({ today, prices: freshT.prices, pricesAsOf: freshT.pricesAsOf, oldPrices: freshT.oldPrices, oldAsOf: freshT.oldAsOf, idx: freshT.idx, comps: freshT.comps, snaps: freshT.compSnaps }),
            outlook: C.outlook(wx.om, wx.nws, peaks, today),
            demand: { ski: demandPublic ? demandPublic.ski : null },
            traffic,
          };
          const loop = await syncPricingLearningLoop(env, { tid: freshT.tenant.id, today, T: freshT, out: outMock });
          return { ok: true, logged: loop.learning.total_logged, scored: loop.learning.total_scored, top_moves: loop.plan.top_moves.length };
        });
        await env.DB.prepare('INSERT OR REPLACE INTO snapshots (tenant_id,source,as_of,label,json) VALUES (?,?,?,?,?)')
          .bind(T.tenant.id, 'cron_sync', new Date().toISOString(), 'REAL', JSON.stringify({ cron: event?.cron || 'manual', today, results: out })).run().catch(() => {});
        cache.del(`t:${T.tenant.id}`); cache.del(`b:${T.tenant.id}`);
      }
    };
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(runAll());
    else await runAll();
  },
};
