import assert from "node:assert/strict";
import test from "node:test";
import app from "./worker.js";

const EMAIL = "owner@example.com";
const OLD = "old-passcode-value";
const NEXT = "new-passcode-value";

function createDb(seed) {
  const tenants = new Map(Object.entries(seed.tenants || {}));
  const attempts = new Map();
  function apply(sql, args) {
    if (sql.startsWith("SELECT id,password_hash")) {
      const row = tenants.get(args[0]);
      return { first: row ? { id: args[0], password_hash: row.password_hash } : null };
    }
    if (sql.startsWith("SELECT password_hash, password_set_at")) {
      const row = tenants.get(args[0]);
      return { first: row ? { password_hash: row.password_hash, password_set_at: row.password_set_at } : null };
    }
    if (sql.startsWith("SELECT key,count FROM login_attempts")) {
      const cutoff = args[args.length - 1];
      const results = [];
      for (const key of args.slice(0, -1)) {
        const row = attempts.get(key);
        if (row && row.window_start > cutoff) results.push({ key, count: row.count });
      }
      return { all: { results } };
    }
    if (sql.startsWith("INSERT INTO login_attempts")) {
      const [key, now, cutoff] = args;
      const row = attempts.get(key);
      if (!row || row.window_start <= cutoff) attempts.set(key, { window_start: now, count: 1 });
      else row.count += 1;
      return { run: { meta: { changes: 1 } } };
    }
    if (sql.startsWith("UPDATE tenants SET password_hash=?, password_set_at=? WHERE id=? AND password_hash IS NOT NULL")) {
      const [hash, at, id] = args;
      const row = tenants.get(id);
      if (!row || !row.password_hash) return { run: { meta: { changes: 0 } } };
      row.password_hash = hash;
      row.password_set_at = at;
      return { run: { meta: { changes: 1 } } };
    }
    throw new Error("unexpected sql " + sql);
  }
  const DB = {
    prepare(sql) {
      const stmt = {
        bind(...args) { stmt.args = args; return stmt; },
        args: [],
        first() { return Promise.resolve(apply(sql, stmt.args).first); },
        all() { return Promise.resolve(apply(sql, stmt.args).all); },
        run() { return Promise.resolve(apply(sql, stmt.args).run); },
      };
      return stmt;
    },
    batch(stmts) { return Promise.all(stmts.map((s) => s.run())); },
  };
  return { DB, tenants, attempts };
}

function envFor(db) {
  return { DB: db.DB, SESSION_SECRET: "test-session-secret", SHARED_LOGIN_EMAIL: EMAIL };
}

function post(path, data, ip = "203.0.113.8") {
  return new Request("https://dash.example" + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://dash.example",
      "cf-connecting-ip": ip,
    },
    body: JSON.stringify(data),
  });
}

async function hashOf(password) {
  const enc = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 100000 }, key, 256);
  const b64 = (u8) => btoa(String.fromCharCode(...u8)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  return `pbkdf2$sha256$100000$${b64(salt)}$${b64(new Uint8Array(bits))}`;
}

test("reset replaces the breckhaus hash and signs in", async () => {
  const oldHash = await hashOf(OLD);
  const db = createDb({ tenants: { breckhaus: { password_hash: oldHash, password_set_at: 1 } } });
  const res = await app.fetch(post("/api/reset-password", { email: EMAIL, password: NEXT, confirm: NEXT, tenant: "other" }), envFor(db));
  assert.equal(res.status, 200);
  assert.match(res.headers.get("set-cookie") || "", /^bh=breckhaus\./);
  assert.notEqual(db.tenants.get("breckhaus").password_hash, oldHash);
  assert.equal(db.tenants.get("breckhaus").password_set_at > 1, true);
  const again = await app.fetch(post("/api/login", { email: EMAIL, password: NEXT }), envFor(db));
  assert.equal(again.status, 200);
  const old = await app.fetch(post("/api/login", { email: EMAIL, password: OLD }, "203.0.113.9"), envFor(db));
  assert.equal(old.status, 401);
});

test("a locked-out sign-in cannot reset the passcode", async () => {
  const oldHash = await hashOf(OLD);
  const db = createDb({ tenants: { breckhaus: { password_hash: oldHash, password_set_at: 1 } } });
  const env = envFor(db);
  for (let i = 0; i < 10; i++) {
    const denied = await app.fetch(post("/api/login", { email: "nope@example.com", password: "wrong-password" }), env);
    assert.equal(denied.status, 401);
  }
  const blocked = await app.fetch(post("/api/reset-password", { email: EMAIL, password: NEXT, confirm: NEXT }), env);
  assert.equal(blocked.status, 429);
  assert.equal(db.tenants.get("breckhaus").password_hash, oldHash);
  const still = await app.fetch(post("/api/login", { email: EMAIL, password: OLD }), env);
  assert.equal(still.status, 429);
});

test("a wrong email counts toward the same lockout and does not change the hash", async () => {
  const oldHash = "pbkdf2$sha256$100000$aa$bb";
  const db = createDb({ tenants: { breckhaus: { password_hash: oldHash, password_set_at: 1 } } });
  const res = await app.fetch(post("/api/reset-password", { email: "nope@example.com", password: NEXT, confirm: NEXT }), envFor(db));
  assert.equal(res.status, 401);
  assert.equal(db.tenants.get("breckhaus").password_hash, oldHash);
  assert.equal(db.attempts.get("ip:203.0.113.8").count, 1);
  assert.equal(db.attempts.get("tenant:breckhaus").count, 1);
});

test("a short passcode is rejected without burning a lockout attempt", async () => {
  const oldHash = "pbkdf2$sha256$100000$aa$bb";
  const db = createDb({ tenants: { breckhaus: { password_hash: oldHash, password_set_at: 1 } } });
  const res = await app.fetch(post("/api/reset-password", { email: EMAIL, password: "short", confirm: "short" }), envFor(db));
  assert.equal(res.status, 400);
  assert.equal(db.attempts.size, 0);
  assert.equal(db.tenants.get("breckhaus").password_hash, oldHash);
});

test("reset is refused when no passcode exists yet", async () => {
  const db = createDb({ tenants: { breckhaus: { password_hash: null, password_set_at: null } } });
  const res = await app.fetch(post("/api/reset-password", { email: EMAIL, password: NEXT, confirm: NEXT }), envFor(db));
  const body = await res.json();
  assert.equal(res.status, 409);
  assert.equal(body.setup_required, true);
  assert.equal(db.tenants.get("breckhaus").password_hash, null);
});
