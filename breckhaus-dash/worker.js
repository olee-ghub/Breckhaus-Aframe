import * as C from './compute.js';
import {
  fetchWeather,
  mockWeather,
  fetchHospitableReservations,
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
    const tenant = await DB.prepare('SELECT * FROM tenants WHERE id=?').bind(tid).first();
    if (!tenant) return null;
    const [res, snaps, asofs, comps, excludedComps, compSnaps] = await Promise.all([
      DB.prepare('SELECT platform,booked,arrive,depart,nights,revenue_cents,status,owner_stay FROM reservations WHERE tenant_id=?').bind(tid).all(),
      DB.prepare('SELECT source,as_of,label,json FROM snapshots WHERE tenant_id=?').bind(tid).all(),
      DB.prepare('SELECT DISTINCT as_of FROM price_history WHERE tenant_id=? ORDER BY as_of DESC LIMIT 2').bind(tid).all(),
      // Active apples-to-apples comps (up to 12).
      DB.prepare("SELECT comp_id,name,area,airbnb_url,beds,baths,sleeps,status FROM market_comps WHERE tenant_id=? AND status='active' ORDER BY sort, name LIMIT 12").bind(tid).all().then((r) => r.results).catch(() => []),
      DB.prepare("SELECT comp_id,name,area,beds,baths,sleeps,status FROM market_comps WHERE tenant_id=? AND status='excluded' ORDER BY sort, name LIMIT 12").bind(tid).all().then((r) => r.results).catch(() => []),
      DB.prepare("SELECT comp_id,as_of,weekend_rate,avg30,avg60,booked_next30 FROM market_comp_snapshots WHERE tenant_id=? AND as_of >= date('now','-45 days') ORDER BY as_of DESC LIMIT 1200").bind(tid).all().then((r) => r.results).catch(() => []),
    ]);
    const snap = {}; for (const s of snaps.results) snap[s.source] = { as_of: s.as_of, label: s.label, data: JSON.parse(s.json) };
    const pq = (a) => DB.prepare('SELECT stay_date,price,booked,min_stay,demand FROM price_history WHERE tenant_id=? AND as_of=? ORDER BY stay_date LIMIT 1000').bind(tid, a).all().then((r) => r.results);
    const prices = asofs.results[0] ? await pq(asofs.results[0].as_of) : [];
    const prevPrices = asofs.results[1] ? await pq(asofs.results[1].as_of) : null;
    // Breckhaus' own "change since last week": the newest price snapshot at least 7 days older than the latest one.
    let oldAsOf = null, oldPrices = null;
    if (asofs.results[0]) {
      const cut = C.fromDay(C.toDay(asofs.results[0].as_of) - 7);
      const o = await DB.prepare('SELECT MAX(as_of) a FROM price_history WHERE tenant_id=? AND as_of<=?').bind(tid, cut).first().catch(() => null);
      if (o && o.a) { oldAsOf = o.a; oldPrices = await pq(o.a); }
    }
    const idx = C.buildNightIndex(res.results);
    let plFeed = null, plFeedNights = [];
    try {
      plFeed = await DB.prepare('SELECT as_of,source,listing_id,notes FROM pricelabs_market_feed WHERE tenant_id=? ORDER BY as_of DESC LIMIT 1').bind(tid).first();
      if (plFeed) {
        const nr = await DB.prepare('SELECT stay_date,bedroom_set,median,p75,p90,n,breckhaus_list,breckhaus_open FROM pricelabs_market_feed_nights WHERE tenant_id=? AND as_of=? ORDER BY stay_date, bedroom_set').bind(tid, plFeed.as_of).all();
        plFeedNights = nr.results || [];
      }
    } catch { plFeed = null; plFeedNights = []; }
    const val = { tenant, reservations: res.results, idx, comps, excludedComps, compSnaps, oldAsOf, oldPrices, resCount: res.results.length, platforms: countBy(res.results), snap, prices, prevPrices, pricesAsOf: asofs.results[0] && asofs.results[0].as_of, plFeed, plFeedNights };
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
  if (!force && last && Date.now() - last < 3600e3) return { cached: true };
  return once(`hsync:${tenant.id}`, async () => {
    const rows = await fetchHospitableReservations(token, tenant.hospitable_property_id);
    const st = env.DB.prepare('INSERT OR REPLACE INTO reservations (tenant_id,rid,platform,booked,arrive,depart,nights,revenue_cents,status,owner_stay,source) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
    const batch = rows.map((r) => st.bind(tenant.id, r.rid, r.platform, r.booked, r.arrive, r.depart, r.nights, r.revenue_cents, r.status, r.owner_stay, 'hospitable'));
    batch.push(env.DB.prepare('INSERT OR REPLACE INTO snapshots (tenant_id,source,as_of,label,json) VALUES (?,?,?,?,?)').bind(tenant.id, 'hospitable_sync', new Date().toISOString(), 'REAL', JSON.stringify({ rows: rows.length })));
    for (let i = 0; i < batch.length; i += 100) await env.DB.batch(batch.slice(i, i + 100));
    cache.del(`t:${tenant.id}`); cache.del(`b:${tenant.id}`);
    return { ok: true, rows: rows.length };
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

async function getTrends(env, tenant, snap, force = false) {
  if (env.MOCK_UPSTREAM === '1' || !env.SERPAPI_API_KEY) return snap.demand_trends ? snap.demand_trends.data : null;
  const cached = snap.demand_trends;
  const last = cached && Date.parse(cached.as_of);
  if (!force && last && Date.now() - last < 24 * 3600e3) return cached.data;
  return once(`trends:${tenant.id}`, async () => {
    try {
      const data = await fetchGoogleTrends(env.SERPAPI_API_KEY);
      await env.DB.prepare('INSERT OR REPLACE INTO snapshots (tenant_id,source,as_of,label,json) VALUES (?,?,?,?,?)').bind(tenant.id, 'demand_trends', data.as_of, 'REAL', JSON.stringify(data)).run();
      return data;
    } catch {
      return cached ? cached.data : null;
    }
  });
}

async function getDemandPublic(env, tenant, snap, today, force = false) {
  if (env.MOCK_UPSTREAM === '1') return null;
  const cached = snap.demand_public;
  const last = cached && Date.parse(cached.as_of);
  if (!force && last && Date.now() - last < 12 * 3600e3) return cached.data;
  return once(`dempub:${tenant.id}`, async () => {
    try {
      const data = await fetchDemandPublic(today);
      await env.DB.prepare('INSERT OR REPLACE INTO snapshots (tenant_id,source,as_of,label,json) VALUES (?,?,?,?,?)').bind(tenant.id, 'demand_public', data.as_of, 'REAL', JSON.stringify(data)).run();
      return data;
    } catch {
      return cached ? cached.data : null;
    }
  });
}

async function getTraffic(env, tenant, snap, force = false) {
  if (env.MOCK_UPSTREAM === '1') return null;
  const key = `traf:${tenant.id}`;
  const hit = !force && cache.get(key);
  if (hit) return hit;
  return once(key, async () => {
    try {
      const data = await fetchColoradoTraffic(env.CDOT_COTRIP_API_KEY);
      cache.set(key, data, 10 * 60e3);
      await env.DB.prepare('INSERT OR REPLACE INTO snapshots (tenant_id,source,as_of,label,json) VALUES (?,?,?,?,?)').bind(tenant.id, 'traffic_corridors', data.as_of, 'REAL', JSON.stringify(data)).run().catch(() => {});
      return data;
    } catch {
      return snap.traffic_corridors ? snap.traffic_corridors.data : null;
    }
  });
}

async function getWeather(env, today) {
  if (env.MOCK_UPSTREAM === '1') return mockWeather(today);
  const key = `wx:${today}`; const hit = cache.get(key); if (hit) return hit;
  return once(key, async () => {
    try { const w = await fetchWeather(); cache.set(key, w, 30 * 60e3); return w; }
    catch { const w = { ...mockWeather(today), label: 'EXAMPLE', note: 'weather sources unreachable' }; cache.set(key, w, 5 * 60e3); return w; }
  });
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
        getWeather(env, today),
        getTraffic(env, T.tenant, T.snap),
        getTrends(env, T.tenant, T.snap),
        getDemandPublic(env, T.tenant, T.snap, today),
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
      const mp = flags.find((f) => /^minprice/.test(f.id)), mm = mp && /(\d+)% of the next (\d+) nights/.exec(mp.title || '');
      out.strategy = C.strategy({ pace: ds && !ds.stale ? ds.pace : null, floorShare: mm ? Number(mm[1]) : null, gaps: out.gaps, channels: out.channels, rp: out.rp, today });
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

// ---------- router ----------
async function body(req) { const t = await req.text(); if (t.length > 4000) throw Object.assign(new Error('too large'), { status: 413 }); try { return JSON.parse(t || '{}'); } catch { throw Object.assign(new Error('bad json'), { status: 400 }); } }

async function api(req, env, ctx, url, s) {
  const p = url.pathname, m = req.method, tid = s.tenant;
  if (p === '/api/bundle' && m === 'GET') { const b = await bundle(env, s, ctx, url); return b ? json(b) : err(404, 'tenant not found'); }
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
      if (url.pathname === '/api/auth-state' && req.method === 'GET') return secure(await authState(env));
      if (PUBLIC.has(url.pathname) || url.pathname.startsWith('/icons/')) return secure(await env.ASSETS.fetch(req));
      const s = await readSession(env, req);
      if (url.pathname.startsWith('/api/')) return secure(s ? await api(req, env, ctx, url, s) : err(401, 'login required'));
      if (!s) return secure(Response.redirect(`${url.origin}/login`, 302));
      const res = await env.ASSETS.fetch(req);
      const r = new Response(res.body, res); r.headers.set('cache-control', 'no-store'); return secure(r);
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
        await env.DB.prepare('INSERT OR REPLACE INTO snapshots (tenant_id,source,as_of,label,json) VALUES (?,?,?,?,?)')
          .bind(T.tenant.id, 'cron_sync', new Date().toISOString(), 'REAL', JSON.stringify({ cron: event?.cron || 'manual', today, results: out })).run().catch(() => {});
        cache.del(`t:${T.tenant.id}`); cache.del(`b:${T.tenant.id}`);
      }
    };
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(runAll());
    else await runAll();
  },
};
