import app from './worker.js';
import { FILES } from './assets.js';

const ALIAS = { '/': '/index.html', '/login': '/login.html' };
const LONG_CACHE = new Set(['/style.css', '/login.js', '/manifest.webmanifest', '/sw.js']);
const DECODED = new Map();

function fnv1a(bytes) {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

function getAsset(key) {
  let hit = DECODED.get(key);
  if (hit) return hit;
  const f = FILES[key];
  if (!f) return null;
  const binStr = atob(f.b64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
  const etag = `W/"${bytes.length.toString(16)}-${fnv1a(bytes)}"`;
  hit = { bytes, ct: f.ct, etag };
  DECODED.set(key, hit);
  return hit;
}

const ASSETS = {
  async fetch(req) {
    const p = new URL(req.url).pathname;
    const key = ALIAS[p] || p;
    const asset = getAsset(key);
    if (!asset) return new Response('Not found', { status: 404 });
    const cc = (LONG_CACHE.has(key) || key.startsWith('/icons/'))
      ? 'public, max-age=300, stale-while-revalidate=86400'
      : (key === '/app.js' ? 'private, no-cache' : 'no-store');
    const inm = req.headers.get('if-none-match');
    if (inm && inm.trim() === asset.etag && key !== '/index.html' && key !== '/login.html') {
      return new Response(null, { status: 304, headers: { etag: asset.etag, 'cache-control': cc } });
    }
    return new Response(asset.bytes, {
      headers: {
        'content-type': asset.ct,
        'cache-control': cc,
        etag: asset.etag,
      },
    });
  },
};

export default {
  fetch(req, env, ctx) { return app.fetch(req, Object.assign(Object.create(null), env, { ASSETS }), ctx); },
  scheduled(event, env, ctx) { return app.scheduled ? app.scheduled(event, env, ctx) : undefined; },
};
