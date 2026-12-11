import schema from "./schema.sql?raw";
import { DEFAULT_CATEGORIES } from "@/core/types";
import { BUILTIN_RULES } from "@/core/builtinRules";

export interface ExecResult { changes: number; lastId: number }

/** The one database seam: tauri (rusqlite, single connection) in the app, better-sqlite3 in tests. */
export interface Db {
  exec(sql: string, params?: unknown[]): Promise<ExecResult>;
  all<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Runs fn inside BEGIN/COMMIT; any throw rolls back every write made in fn. */
  tx<T>(fn: () => Promise<T>): Promise<T>;
}

export const now = () => new Date().toISOString();

export async function migrate(db: Db): Promise<void> {
  for (const stmt of schema.split(";").map((s) => s.trim()).filter(Boolean)) {
    await db.exec(stmt);
  }
  await db.exec(
    "INSERT OR IGNORE INTO accounts(id, name, kind) VALUES (1, 'Robinhood Gold', 'credit_card'), (2, 'BoA Checking', 'checking')",
  );
  const [{ n }] = await db.all<{ n: number }>("SELECT count(*) AS n FROM categories");
  if (n === 0) {
    for (const [i, name] of DEFAULT_CATEGORIES.entries()) {
      await db.exec("INSERT INTO categories(name, sort) VALUES (?, ?)", [name, i]);
    }
  }
  for (const b of BUILTIN_RULES) {
    await db.exec(
      "INSERT OR IGNORE INTO rules(pattern, category_id, exclude, source, created_at) VALUES (?, (SELECT id FROM categories WHERE name = ?), ?, 'builtin', ?)",
      [b.pattern, b.category ?? null, b.exclude ? 1 : 0, now()],
    );
  }
}
