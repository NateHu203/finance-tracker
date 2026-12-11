import type { ExistingTxn } from "@/core/dedupe";
import type { Account, AccountName, Category, Rule, Txn } from "@/core/types";
import type { Spend } from "@/core/stats";
import type { Db } from "./db";

export async function loadRules(db: Db): Promise<Rule[]> {
  const rows = await db.all<{ id: number; pattern: string; category_id: number | null; name: string | null; exclude: number; source: Rule["source"] }>(
    "SELECT r.id, r.pattern, r.category_id, c.name, r.exclude, r.source FROM rules r LEFT JOIN categories c ON c.id = r.category_id",
  );
  return rows.map((r) => ({ id: r.id, pattern: r.pattern, categoryId: r.category_id, categoryName: r.name, exclude: !!r.exclude, source: r.source }));
}

export async function existingTxns(db: Db): Promise<ExistingTxn[]> {
  const rows = await db.all<{ id: number; name: AccountName; txn_date: string; amount_cents: number; desc_key: string }>(
    "SELECT t.id, a.name, t.txn_date, t.amount_cents, t.desc_key FROM txns t JOIN accounts a ON a.id = t.account_id",
  );
  return rows.map((r) => ({ id: r.id, accountName: r.name, txnDate: r.txn_date, amountCents: r.amount_cents, descKey: r.desc_key }));
}

export async function existingShas(db: Db): Promise<Set<string>> {
  return new Set((await db.all<{ sha256: string }>("SELECT sha256 FROM statements")).map((r) => r.sha256));
}

export async function categoryIdByName(db: Db): Promise<Map<string, number>> {
  return new Map((await db.all<{ id: number; name: string }>("SELECT id, name FROM categories")).map((r) => [r.name, r.id]));
}

export async function accountIdByName(db: Db, name: AccountName): Promise<number> {
  const [row] = await db.all<{ id: number }>("SELECT id FROM accounts WHERE name = ?", [name]);
  if (!row) throw new Error(`Unknown account ${name}`);
  return row.id;
}

export async function listAccounts(db: Db): Promise<Account[]> {
  return db.all<Account>("SELECT id, name, kind FROM accounts ORDER BY id");
}

export async function countTxns(db: Db): Promise<number> {
  return (await db.all<{ n: number }>("SELECT count(*) AS n FROM txns"))[0].n;
}

export async function countStatements(db: Db): Promise<number> {
  return (await db.all<{ n: number }>("SELECT count(*) AS n FROM statements"))[0].n;
}

/** Every transaction as the statistics read it. */
export async function spendRows(db: Db): Promise<Spend> {
  const rows = await db.all<{ txn_date: string; amount_cents: number; category_id: number | null; excluded: number }>(
    "SELECT txn_date, amount_cents, category_id, excluded FROM txns",
  );
  return rows.map((r) => ({ txnDate: r.txn_date, amountCents: r.amount_cents, categoryId: r.category_id, excluded: !!r.excluded }));
}

export async function listCategories(db: Db): Promise<Category[]> {
  return db.all<Category>("SELECT id, name, sort FROM categories ORDER BY sort, id");
}

/** A transaction with the names the screens show next to it. */
export interface TxnRow extends Txn {
  categoryName: string | null;
  accountName: AccountName;
}

const TXN_SELECT = `SELECT t.id, t.account_id AS accountId, t.txn_date AS txnDate, t.amount_cents AS amountCents, t.raw_desc AS rawDesc,
  t.merchant, t.desc_key AS descKey, t.kind, t.category_id AS categoryId, t.category_source AS categorySource,
  t.excluded, t.exclude_reason AS excludeReason, t.note, c.name AS categoryName, a.name AS accountName
  FROM txns t JOIN accounts a ON a.id = t.account_id LEFT JOIN categories c ON c.id = t.category_id`;

const toTxnRow = (r: TxnRow) => ({ ...r, excluded: !!r.excluded });

export async function recentTxns(db: Db, month: string, limit: number): Promise<TxnRow[]> {
  const rows = await db.all<TxnRow>(`${TXN_SELECT} WHERE t.txn_date LIKE ? ORDER BY t.txn_date DESC, t.id DESC LIMIT ?`, [`${month}-%`, limit]);
  return rows.map(toTxnRow);
}
