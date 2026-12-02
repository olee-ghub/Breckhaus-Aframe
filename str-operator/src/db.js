import { DatabaseSync } from "node:sqlite";
import { sqlStatements } from "./schema.js";

export async function applySchema(store) {
  for (const statement of sqlStatements()) {
    await store.exec(statement);
  }
}

export function openSqlite(filename = ":memory:") {
  const db = new DatabaseSync(filename);
  return {
    kind: "sqlite",
    async exec(sql) {
      db.exec(sql);
    },
    async all(sql, params = []) {
      return db.prepare(sql).all(...params);
    },
    async get(sql, params = []) {
      return db.prepare(sql).get(...params) ?? null;
    },
    async run(sql, params = []) {
      db.prepare(sql).run(...params);
    },
  };
}

export function wrapD1(d1) {
  return {
    kind: "d1",
    async exec(sql) {
      await d1.prepare(sql).run();
    },
    async all(sql, params = []) {
      const result = await d1.prepare(sql).bind(...params).all();
      return result.results ?? [];
    },
    async get(sql, params = []) {
      return (await d1.prepare(sql).bind(...params).first()) ?? null;
    },
    async run(sql, params = []) {
      await d1.prepare(sql).bind(...params).run();
    },
  };
}
