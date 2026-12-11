import type { ExistingTxn } from "@/core/dedupe";
import type { Account, AccountName, Category, Rule, Statement, Txn } from "@/core/types";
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

export interface TxnFilter {
  q?: string;
  month?: string;
  categoryId?: number | "none";
  accountId?: number;
  statementId?: number;
}

export async function listTxns(db: Db, f: TxnFilter): Promise<TxnRow[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (f.month) { where.push("t.txn_date LIKE ?"); params.push(`${f.month}-%`); }
  if (f.categoryId === "none") where.push("t.category_id IS NULL AND t.excluded = 0");
  else if (f.categoryId) { where.push("t.category_id = ?"); params.push(f.categoryId); }
  if (f.accountId) { where.push("t.account_id = ?"); params.push(f.accountId); }
  if (f.statementId) { where.push("EXISTS (SELECT 1 FROM txn_sources s WHERE s.txn_id = t.id AND s.statement_id = ?)"); params.push(f.statementId); }
  if (f.q?.trim()) {
    const q = f.q.trim();
    const cents = /^\$?[\d,]+(\.\d{1,2})?$/.test(q) ? Math.round(Number(q.replace(/[$,]/g, "")) * 100) : null;
    where.push(`(t.merchant LIKE ? OR t.raw_desc LIKE ?${cents !== null ? " OR abs(t.amount_cents) = ?" : ""})`);
    params.push(`%${q}%`, `%${q}%`, ...(cents !== null ? [cents] : []));
  }
  const sql = `${TXN_SELECT}${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY t.txn_date DESC, t.id DESC`;
  return (await db.all<TxnRow>(sql, params)).map(toTxnRow);
}

export async function getTxn(db: Db, id: number): Promise<TxnRow | null> {
  const [row] = await db.all<TxnRow>(`${TXN_SELECT} WHERE t.id = ?`, [id]);
  return row ? toTxnRow(row) : null;
}

export interface TxnSource { statementId: number; fileName: string; storedPath: string; page: number | null; line: number | null }

export async function txnSources(db: Db, txnId: number): Promise<TxnSource[]> {
  return db.all<TxnSource>(
    `SELECT st.id AS statementId, st.file_name AS fileName, st.stored_path AS storedPath, s.page, s.line
     FROM txn_sources s JOIN statements st ON st.id = s.statement_id WHERE s.txn_id = ? ORDER BY st.imported_at, st.id`,
    [txnId],
  );
}

export async function setNote(db: Db, txnId: number, note: string): Promise<void> {
  await db.exec("UPDATE txns SET note = ? WHERE id = ?", [note.trim() || null, txnId]);
}

export async function createCategory(db: Db, name: string): Promise<number> {
  const clean = name.trim();
  const [existing] = await db.all<{ id: number }>("SELECT id FROM categories WHERE lower(name) = lower(?)", [clean]);
  if (existing) return existing.id;
  const { lastId } = await db.exec("INSERT INTO categories(name, sort) VALUES (?, (SELECT coalesce(max(sort), -1) + 1 FROM categories))", [clean]);
  return lastId;
}

export interface StatementRow extends Statement { accountName: AccountName; txnCount: number }

export async function listStatements(db: Db): Promise<StatementRow[]> {
  return db.all<StatementRow>(
    `SELECT st.id, st.account_id AS accountId, st.file_name AS fileName, st.sha256, st.stored_path AS storedPath,
       st.period_start AS periodStart, st.period_end AS periodEnd, st.imported_at AS importedAt, a.name AS accountName,
       (SELECT count(*) FROM txn_sources s WHERE s.statement_id = st.id) AS txnCount
     FROM statements st JOIN accounts a ON a.id = st.account_id ORDER BY st.period_end DESC, st.id DESC`,
  );
}
