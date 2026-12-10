import app from './worker.js';
import { FILES } from './assets.js';
const bin = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const ALIAS = { '/': '/index.html', '/login': '/login.html' };
const ASSETS = { async fetch(req) {
  const p = new URL(req.url).pathname; const f = FILES[ALIAS[p] || p];
  if (!f) return new Response('Not found', { status: 404 });
  return new Response(bin(f.b64), { headers: { 'content-type': f.ct, 'cache-control': 'no-cache' } });
} };
export default {
  fetch(req, env, ctx) { return app.fetch(req, Object.assign(Object.create(null), env, { ASSETS }), ctx); },
  scheduled(event, env, ctx) { return app.scheduled ? app.scheduled(event, env, ctx) : undefined; },
};
