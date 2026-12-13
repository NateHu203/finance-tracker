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

const ADDED_TXN_COLUMNS: Array<[string, string]> = [
  ["split_ways", "INTEGER NOT NULL DEFAULT 1"],
  ["person_id", "INTEGER REFERENCES people(id)"],
];

export async function migrate(db: Db): Promise<void> {
  for (const stmt of schema.split(";").map((s) => s.trim()).filter(Boolean)) {
    await db.exec(stmt);
  }
  // Databases made before a column existed: add it (CREATE TABLE IF NOT EXISTS leaves old tables as they were).
  const txnCols = new Set((await db.all<{ name: string }>("SELECT name FROM pragma_table_info('txns')")).map((c) => c.name));
  for (const [col, def] of ADDED_TXN_COLUMNS) {
    if (!txnCols.has(col)) await db.exec(`ALTER TABLE txns ADD COLUMN ${col} ${def}`);
  }
  await db.exec(
    "INSERT OR IGNORE INTO accounts(id, name, kind) VALUES (1, 'Robinhood Gold', 'credit_card'), (2, 'BoA Checking', 'checking'), (3, 'BoA Credit Card', 'credit_card')",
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
