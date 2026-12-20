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

const SCHEMA = schema.split(";").map((s) => s.trim()).filter(Boolean);
const ACCOUNTS_DDL = SCHEMA.find((s) => /CREATE TABLE IF NOT EXISTS accounts\b/.test(s))!;

/** The three accounts every install starts with: [id, name, kind, source, color]. */
const SEED_ACCOUNTS = [
  [1, "Robinhood Gold", "credit_card", "robinhood_card", "gold"],
  [2, "BoA Checking", "checking", "boa_deposit", "red"],
  [3, "BoA Credit Card", "credit_card", "boa_card", "navy"],
] as const;

/**
 * Accounts made before accounts were editable have only id, name and kind.
 * SQLite can't change a CHECK in place, so copy them into the new shape,
 * keeping every id. Foreign keys are off for the swap (the pragma can't
 * change inside a transaction) and checked before it commits.
 */
async function rebuildOldAccounts(db: Db): Promise<void> {
  const cols = new Set((await db.all<{ name: string }>("SELECT name FROM pragma_table_info('accounts')")).map((c) => c.name));
  if (cols.size === 0 || cols.has("source")) return;
  await db.exec("PRAGMA foreign_keys = OFF");
  try {
    await db.tx(async () => {
      await db.exec(ACCOUNTS_DDL.replace("IF NOT EXISTS accounts", "accounts_new"));
      const map = (field: 3 | 4, fallback: string) =>
        `CASE name ${SEED_ACCOUNTS.map((a) => `WHEN '${a[1]}' THEN '${a[field]}'`).join(" ")} ELSE '${fallback}' END`;
      await db.exec(
        `INSERT INTO accounts_new(id, name, kind, source, color, hidden, sort)
         SELECT id, name, kind, ${map(3, "boa_deposit")}, ${map(4, "graphite")}, 0, id * 10 FROM accounts`,
      );
      await db.exec("DROP TABLE accounts");
      await db.exec("ALTER TABLE accounts_new RENAME TO accounts");
      const broken = await db.all("PRAGMA foreign_key_check");
      if (broken.length) throw new Error(`Account migration would break ${broken.length} links; nothing was changed.`);
    });
  } finally {
    await db.exec("PRAGMA foreign_keys = ON");
  }
}

export async function migrate(db: Db): Promise<void> {
  await rebuildOldAccounts(db);
  for (const stmt of SCHEMA) {
    await db.exec(stmt);
  }
  // Databases made before a column existed: add it (CREATE TABLE IF NOT EXISTS leaves old tables as they were).
  const txnCols = new Set((await db.all<{ name: string }>("SELECT name FROM pragma_table_info('txns')")).map((c) => c.name));
  for (const [col, def] of ADDED_TXN_COLUMNS) {
    if (!txnCols.has(col)) await db.exec(`ALTER TABLE txns ADD COLUMN ${col} ${def}`);
  }
  const [{ accounts }] = await db.all<{ accounts: number }>("SELECT count(*) AS accounts FROM accounts");
  if (accounts === 0) {
    for (const [id, name, kind, source, color] of SEED_ACCOUNTS) {
      await db.exec("INSERT INTO accounts(id, name, kind, source, color, hidden, sort) VALUES (?, ?, ?, ?, ?, 0, ?)", [id, name, kind, source, color, id * 10]);
    }
  }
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
