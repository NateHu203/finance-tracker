import type { ExistingTxn } from "@/core/dedupe";
import type { Account, AccountName, Rule } from "@/core/types";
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
