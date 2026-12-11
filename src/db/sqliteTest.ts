import Database from "better-sqlite3";
import type { Db } from "./db";

const norm = (params: unknown[] = []) => params.map((p) => (typeof p === "boolean" ? (p ? 1 : 0) : p));

/** In-memory SQLite for tests. */
export function openTestDb(file = ":memory:"): Db {
  const d = new Database(file);
  d.pragma("foreign_keys = ON");
  const db: Db = {
    async exec(sql, params) {
      const r = d.prepare(sql).run(...norm(params));
      return { changes: r.changes, lastId: Number(r.lastInsertRowid) };
    },
    async all<T>(sql: string, params?: unknown[]) {
      return d.prepare(sql).all(...norm(params)) as T[];
    },
    async tx(fn) {
      d.exec("BEGIN");
      try {
        const out = await fn();
        d.exec("COMMIT");
        return out;
      } catch (e) {
        d.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return db;
}
