import type { ExistingTxn } from "@/core/dedupe";
import type { Account, AccountKind, CardColor, Category, Rule, Statement, StatementSource, Txn, TxnKind } from "@/core/types";
import type { Spend } from "@/core/stats";
import type { ShareMode, SplitRow } from "@/core/split";
import { now, type Db } from "./db";
import { matchForm } from "@/core/merchant";
import { pickRule } from "@/core/rules";

export async function loadRules(db: Db): Promise<Rule[]> {
  const rows = await db.all<{ id: number; pattern: string; category_id: number | null; name: string | null; exclude: number; source: Rule["source"] }>(
    "SELECT r.id, r.pattern, r.category_id, c.name, r.exclude, r.source FROM rules r LEFT JOIN categories c ON c.id = r.category_id",
  );
  return rows.map((r) => ({ id: r.id, pattern: r.pattern, categoryId: r.category_id, categoryName: r.name, exclude: !!r.exclude, source: r.source }));
}

export async function existingTxns(db: Db): Promise<ExistingTxn[]> {
  const rows = await db.all<{ id: number; account_id: number; txn_date: string; amount_cents: number; desc_key: string; raw_desc: string; periods: string | null }>(
    `SELECT t.id, t.account_id, t.txn_date, t.amount_cents, t.desc_key, t.raw_desc,
       (SELECT group_concat(s.period_start || '..' || s.period_end, ',') FROM txn_sources ts JOIN statements s ON s.id = ts.statement_id WHERE ts.txn_id = t.id) AS periods
     FROM txns t`,
  );
  return rows.map((r) => ({
    id: r.id, accountId: r.account_id, txnDate: r.txn_date, amountCents: r.amount_cents, descKey: r.desc_key, rawDesc: r.raw_desc,
    coverage: (r.periods ?? "").split(",").filter(Boolean).map((p) => p.split("..") as [string, string]),
  }));
}

export async function existingShas(db: Db): Promise<Set<string>> {
  return new Set((await db.all<{ sha256: string }>("SELECT sha256 FROM statements")).map((r) => r.sha256));
}

export async function categoryIdByName(db: Db): Promise<Map<string, number>> {
  return new Map((await db.all<{ id: number; name: string }>("SELECT id, name FROM categories")).map((r) => [r.name, r.id]));
}

/** Every account, hidden ones included, in display order, each with its last 4 numbers. */
export async function listAccounts(db: Db): Promise<Account[]> {
  const rows = await db.all<Omit<Account, "hidden" | "last4s"> & { hidden: number; numbers: string | null }>(
    `SELECT a.id, a.name, a.kind, a.source, a.color, a.hidden, a.sort,
       (SELECT group_concat(n.last4, ',') FROM (SELECT last4 FROM account_numbers WHERE account_id = a.id ORDER BY rowid) n) AS numbers
     FROM accounts a ORDER BY a.sort, a.id`,
  );
  return rows.map(({ numbers, ...r }) => ({ ...r, hidden: !!r.hidden, last4s: numbers ? numbers.split(",") : [] }));
}

export interface AccountInput {
  name: string;
  kind: AccountKind;
  source: StatementSource;
  color: CardColor;
  hidden: boolean;
  last4s: string[];
}

/** A change to an account that was refused; the message is shown to the user as is. */
export class AccountError extends Error {}

async function statementCount(db: Db, id: number): Promise<number> {
  return (await db.all<{ n: number }>("SELECT count(*) AS n FROM statements WHERE account_id = ?", [id]))[0].n;
}

/** Every rule an add or edit must pass, checked before anything is written. */
async function checkAccount(db: Db, a: AccountInput, id: number | null): Promise<string> {
  const name = a.name.trim();
  if (!name) throw new AccountError("Give the account a name.");
  const [clash] = await db.all<{ id: number }>("SELECT id FROM accounts WHERE name = ? COLLATE NOCASE AND id IS NOT ?", [name, id]);
  if (clash) throw new AccountError(`Another account is already called ${name}.`);
  for (const n of a.last4s) {
    if (!/^\d{4}$/.test(n)) throw new AccountError("Last 4 digits are four numbers, like 4821.");
    const [other] = await db.all<{ name: string }>(
      "SELECT a.name FROM account_numbers n JOIN accounts a ON a.id = n.account_id WHERE n.last4 = ? AND a.source = ? AND a.id IS NOT ?",
      [n, a.source, id],
    );
    if (other) throw new AccountError(`${other.name} already uses ••${n} for these statements.`);
  }
  if (id !== null) {
    const [was] = await db.all<{ kind: AccountKind; source: StatementSource }>("SELECT kind, source FROM accounts WHERE id = ?", [id]);
    if ((was.kind !== a.kind || was.source !== a.source) && (await statementCount(db, id)) > 0) {
      throw new AccountError("This account has statements, so its type and source can't change.");
    }
  }
  return name;
}

async function writeNumbers(db: Db, id: number, last4s: string[]) {
  await db.exec("DELETE FROM account_numbers WHERE account_id = ?", [id]);
  for (const n of [...new Set(last4s)]) await db.exec("INSERT INTO account_numbers(account_id, last4) VALUES (?, ?)", [id, n]);
}

export async function createAccount(db: Db, a: AccountInput): Promise<number> {
  const name = await checkAccount(db, a, null);
  return db.tx(async () => {
    const [{ next }] = await db.all<{ next: number }>("SELECT coalesce(max(sort), 0) + 10 AS next FROM accounts");
    const { lastId } = await db.exec("INSERT INTO accounts(name, kind, source, color, hidden, sort) VALUES (?, ?, ?, ?, ?, ?)", [
      name, a.kind, a.source, a.color, a.hidden, next,
    ]);
    await writeNumbers(db, lastId, a.last4s);
    return lastId;
  });
}

export async function updateAccount(db: Db, id: number, a: AccountInput): Promise<void> {
  const name = await checkAccount(db, a, id);
  await db.tx(async () => {
    await db.exec("UPDATE accounts SET name = ?, kind = ?, source = ?, color = ?, hidden = ? WHERE id = ?", [name, a.kind, a.source, a.color, a.hidden, id]);
    await writeNumbers(db, id, a.last4s);
  });
}

/** Only an account with no statements can go; one with history is hidden instead. */
export async function deleteAccount(db: Db, id: number): Promise<void> {
  if ((await statementCount(db, id)) > 0) throw new AccountError("This account has statements. Hide it instead.");
  await db.exec("DELETE FROM accounts WHERE id = ?", [id]);
}

export async function accountStats(db: Db): Promise<Map<number, { statements: number; txns: number }>> {
  const rows = await db.all<{ id: number; statements: number; txns: number }>(
    `SELECT a.id, (SELECT count(*) FROM statements s WHERE s.account_id = a.id) AS statements,
       (SELECT count(*) FROM txns t WHERE t.account_id = a.id) AS txns FROM accounts a`,
  );
  return new Map(rows.map((r) => [r.id, { statements: r.statements, txns: r.txns }]));
}

export async function countTxns(db: Db): Promise<number> {
  return (await db.all<{ n: number }>("SELECT count(*) AS n FROM txns"))[0].n;
}

export async function countStatements(db: Db): Promise<number> {
  return (await db.all<{ n: number }>("SELECT count(*) AS n FROM statements"))[0].n;
}

/** Every transaction as the statistics read it. */
export async function spendRows(db: Db): Promise<Spend> {
  const rows = await db.all<{ txn_date: string; amount_cents: number; category_id: number | null; excluded: number; kind: TxnKind; split_ways: number }>(
    "SELECT txn_date, amount_cents, category_id, excluded, kind, split_ways FROM txns",
  );
  return rows.map((r) => ({
    txnDate: r.txn_date, amountCents: r.amount_cents, categoryId: r.category_id, excluded: !!r.excluded, kind: r.kind, splitWays: r.split_ways,
  }));
}

export async function listCategories(db: Db): Promise<Category[]> {
  return db.all<Category>("SELECT id, name, sort FROM categories ORDER BY sort, id");
}

/** A transaction with the names the screens show next to it. */
export interface TxnRow extends Txn {
  categoryName: string | null;
  accountName: string;
  accountColor: CardColor;
  accountKind: AccountKind;
  personName: string | null;
}

const TXN_SELECT = `SELECT t.id, t.account_id AS accountId, t.txn_date AS txnDate, t.amount_cents AS amountCents, t.raw_desc AS rawDesc,
  t.merchant, t.desc_key AS descKey, t.kind, t.category_id AS categoryId, t.category_source AS categorySource,
  t.excluded, t.exclude_reason AS excludeReason, t.note, t.split_ways AS splitWays, t.person_id AS personId,
  c.name AS categoryName, a.name AS accountName, a.color AS accountColor, a.kind AS accountKind, p.name AS personName
  FROM txns t JOIN accounts a ON a.id = t.account_id LEFT JOIN categories c ON c.id = t.category_id LEFT JOIN people p ON p.id = t.person_id`;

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

export interface StatementRow extends Statement { accountName: string; accountColor: CardColor; txnCount: number }

export async function listStatements(db: Db): Promise<StatementRow[]> {
  return db.all<StatementRow>(
    `SELECT st.id, st.account_id AS accountId, st.file_name AS fileName, st.sha256, st.stored_path AS storedPath,
       st.period_start AS periodStart, st.period_end AS periodEnd, st.imported_at AS importedAt, a.name AS accountName, a.color AS accountColor,
       (SELECT count(*) FROM txn_sources s WHERE s.statement_id = st.id) AS txnCount
     FROM statements st JOIN accounts a ON a.id = st.account_id ORDER BY st.period_end DESC, st.id DESC`,
  );
}

export async function renameCategory(db: Db, id: number, name: string): Promise<void> {
  await db.exec("UPDATE categories SET name = ? WHERE id = ?", [name.trim(), id]);
}

/** Moves every transaction and rule from one category to another, then deletes the first. */
export async function mergeCategory(db: Db, fromId: number, intoId: number): Promise<void> {
  if (fromId === intoId) return;
  await db.tx(async () => {
    await db.exec("UPDATE txns SET category_id = ? WHERE category_id = ?", [intoId, fromId]);
    await db.exec("UPDATE rules SET category_id = ? WHERE category_id = ?", [intoId, fromId]);
    await db.exec("DELETE FROM categories WHERE id = ?", [fromId]);
  });
}

export interface RuleRow extends Rule { matches: number }

/** Every rule with how many transactions it is the winning rule for. */
export async function listRules(db: Db): Promise<RuleRow[]> {
  const rules = await loadRules(db);
  const txns = await db.all<{ raw_desc: string }>("SELECT raw_desc FROM txns");
  const counts = new Map<number, number>();
  for (const t of txns) {
    const r = pickRule(t.raw_desc, rules);
    if (r) counts.set(r.id, (counts.get(r.id) ?? 0) + 1);
  }
  return rules
    .map((r) => ({ ...r, matches: counts.get(r.id) ?? 0 }))
    .sort((a, b) => (a.source === b.source ? b.matches - a.matches || a.pattern.localeCompare(b.pattern) : a.source === "user" ? -1 : 1));
}

/** A rule of your own: send transactions whose text contains `pattern` to a category, or exclude them. */
export async function upsertRule(db: Db, pattern: string, target: { categoryId: number } | { exclude: true }): Promise<void> {
  const clean = matchForm(pattern);
  const categoryId = "categoryId" in target ? target.categoryId : null;
  await db.exec(
    `INSERT INTO rules(pattern, category_id, exclude, source, created_at) VALUES (?, ?, ?, 'user', ?)
     ON CONFLICT(pattern, source) DO UPDATE SET category_id = excluded.category_id, exclude = excluded.exclude`,
    [clean, categoryId, categoryId ? 0 : 1, now()],
  );
}

export async function deleteRule(db: Db, id: number): Promise<void> {
  await db.exec("DELETE FROM rules WHERE id = ? AND source = 'user'", [id]);
}

/** How many transactions undoing this import would remove (those found in no other file). */
export async function soleSourceCount(db: Db, statementId: number): Promise<number> {
  const [r] = await db.all<{ n: number }>(
    `SELECT count(*) n FROM txn_sources s WHERE s.statement_id = ?
     AND NOT EXISTS (SELECT 1 FROM txn_sources o WHERE o.txn_id = s.txn_id AND o.statement_id <> s.statement_id)`,
    [statementId],
  );
  return r.n;
}

/** Where a category's money went in a month: one row per merchant. */
export async function categoryMerchants(db: Db, categoryId: number | null, month: string, mode: ShareMode = "full") {
  // My share, as myShareCents: amount - floor(amount / ways) * (ways - 1). SQLite's / truncates, so floor by hand.
  const amount = mode === "full"
    ? "amount_cents"
    : `CASE WHEN split_ways > 1 AND kind IN ('charge','refund')
        THEN amount_cents - ((amount_cents - ((amount_cents % split_ways) + split_ways) % split_ways) / split_ways) * (split_ways - 1)
        ELSE amount_cents END`;
  return db.all<{ merchant: string; visits: number; cents: number }>(
    `SELECT merchant, count(*) visits, sum(${amount}) cents FROM txns
     WHERE excluded = 0 AND txn_date LIKE ? AND ${categoryId === null ? "category_id IS NULL" : "category_id = ?"}
     GROUP BY merchant ORDER BY cents DESC`,
    categoryId === null ? [`${month}-%`] : [`${month}-%`, categoryId],
  );
}

export interface Person { id: number; name: string }

export async function listPeople(db: Db): Promise<Person[]> {
  return db.all<Person>("SELECT id, name FROM people ORDER BY name COLLATE NOCASE");
}

/** The person with this name (any letter case), created if new. */
export async function createPerson(db: Db, name: string): Promise<number> {
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean) throw new Error("Name is empty");
  await db.exec("INSERT OR IGNORE INTO people(name, created_at) VALUES (?, ?)", [clean, now()]);
  return (await db.all<{ id: number }>("SELECT id FROM people WHERE name = ?", [clean]))[0].id;
}

/** Every transaction that names a person: split with them, or a repayment from them. */
export async function splitRows(db: Db): Promise<SplitRow[]> {
  const rows = await db.all<Omit<SplitRow, "excluded"> & { excluded: number }>(
    `SELECT t.person_id AS personId, p.name AS personName, t.txn_date AS txnDate, t.amount_cents AS amountCents, t.split_ways AS splitWays,
       t.kind, t.excluded, t.exclude_reason AS excludeReason
     FROM txns t JOIN people p ON p.id = t.person_id`,
  );
  return rows.map((r) => ({ ...r, excluded: !!r.excluded }));
}
