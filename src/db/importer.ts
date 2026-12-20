import type { ImportPreview, PlannedTxn } from "@/core/dedupe";
import { rulePattern } from "@/core/merchant";
import { REPAYMENT } from "@/core/split";
import { classifyKind, pickRule } from "@/core/rules";
import type { AccountKind, CategorySource, ParsedStatement } from "@/core/types";
import { now, type Db } from "./db";
import { isDeposit } from "@/core/accounts";
import { categoryIdByName, loadRules } from "./repo";

export interface CommitArgs {
  preview: ImportPreview;
  file: { name: string; sha256: string; storedPath: string };
  parsed: ParsedStatement;
  /** The account the statement goes into. */
  accountId: number;
  /** A last 4 this import adds to the account (adopted, or a replacement card picked in the ask step). */
  addLast4?: string | null;
  /** merchant display name → category name, from the import dialog. */
  merchantChoices: Record<string, string>;
  /** parsed ordinal → "new", or the id of the existing transaction it is the same as. */
  uncertainChoices: Record<number, "new" | number>;
}

async function upsertUserRule(db: Db, pattern: string, categoryId: number) {
  await db.exec(
    `INSERT INTO rules(pattern, category_id, exclude, source, created_at) VALUES (?, ?, 0, 'user', ?)
     ON CONFLICT(pattern, source) DO UPDATE SET category_id = excluded.category_id, exclude = 0`,
    [pattern, categoryId, now()],
  );
}

/** Spec 5.3 step 4: write everything in one transaction, or nothing. */
export async function commitImport(db: Db, a: CommitArgs): Promise<{ statementId: number; inserted: number }> {
  return db.tx(async () => {
    const accountId = a.accountId;
    if (a.addLast4) await db.exec("INSERT OR IGNORE INTO account_numbers(account_id, last4) VALUES (?, ?)", [accountId, a.addLast4]);
    const cats = await categoryIdByName(db);
    const { lastId: statementId } = await db.exec(
      "INSERT INTO statements(account_id, file_name, sha256, stored_path, period_start, period_end, imported_at) VALUES (?,?,?,?,?,?,?)",
      [accountId, a.file.name, a.file.sha256, a.file.storedPath, a.parsed.periodStart, a.parsed.periodEnd, now()],
    );
    const link = (txnId: number, p: { page: number | null; line: number | null; ordinal: number }) =>
      db.exec("INSERT INTO txn_sources(txn_id, statement_id, page, line, ordinal) VALUES (?,?,?,?,?)", [txnId, statementId, p.page, p.line, p.ordinal]);

    const toInsert: PlannedTxn[] = [...a.preview.newTxns];
    for (const u of a.preview.uncertain) {
      const choice = a.uncertainChoices[u.parsed.ordinal] ?? "new";
      if (choice === "new") toInsert.push(u.parsed);
      else await link(choice, u.parsed);
    }
    for (const d of a.preview.duplicates) await link(d.existingId, d.parsed);

    for (const [merchant, categoryName] of Object.entries(a.merchantChoices)) {
      const sample = toInsert.find((t) => t.merchant === merchant);
      const categoryId = cats.get(categoryName);
      if (sample && categoryId) await upsertUserRule(db, rulePattern(sample.rawDesc), categoryId);
    }

    for (const t of toInsert.sort((x, y) => x.ordinal - y.ordinal)) {
      const chosen = a.merchantChoices[t.merchant];
      const categoryName = chosen ?? t.categoryName;
      const source: CategorySource = chosen ? "manual" : categoryName ? "rule" : "none";
      const { lastId } = await db.exec(
        `INSERT INTO txns(account_id, txn_date, amount_cents, raw_desc, merchant, desc_key, kind, category_id, category_source, excluded, exclude_reason, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [accountId, t.txnDate, t.amountCents, t.rawDesc, t.merchant, t.descKey, t.kind,
          categoryName ? cats.get(categoryName) ?? null : null, source, t.excluded, t.reason, now()],
      );
      await link(lastId, t);
    }
    return { statementId, inserted: toInsert.length };
  });
}

/** Removes a statement. Transactions that another file also contains stay, with their edits. */
export async function undoImport(db: Db, statementId: number): Promise<{ deleted: number; kept: number }> {
  return db.tx(async () => {
    const linked = (await db.all<{ txn_id: number }>("SELECT txn_id FROM txn_sources WHERE statement_id = ?", [statementId])).map((r) => r.txn_id);
    await db.exec("DELETE FROM txn_sources WHERE statement_id = ?", [statementId]);
    await db.exec("DELETE FROM statements WHERE id = ?", [statementId]);
    let deleted = 0;
    for (const id of linked) {
      const r = await db.exec("DELETE FROM txns WHERE id = ? AND NOT EXISTS (SELECT 1 FROM txn_sources WHERE txn_id = ?)", [id, id]);
      deleted += r.changes;
    }
    return { deleted, kept: linked.length - deleted };
  });
}

/**
 * Re-run the rules over every transaction the user hasn't categorized by hand.
 * Returns how many rows changed category. A matching exclude rule also turns
 * the row into an excluded payment/transfer.
 */
type RuleUpdate =
  | { id: number; exclude: true; kind: string; reason: string }
  | { id: number; exclude: false; categoryId: number | null };

// exclude_reason values that record the user's own "Counts as spending" choice.
const BY_YOU_OUT = "Excluded by you";
const BY_YOU_IN = "Included by you";

/** What re-applying the rules would change; categories you set and your "Counts as spending" choices are left alone. */
async function planReapply(db: Db): Promise<RuleUpdate[]> {
  const rules = await loadRules(db);
  const rows = await db.all<{ id: number; raw_desc: string; amount_cents: number; kind: AccountKind; category_id: number | null; excluded: number; exclude_reason: string | null }>(
    `SELECT t.id, t.raw_desc, t.amount_cents, a.kind, t.category_id, t.excluded, t.exclude_reason
     FROM txns t JOIN accounts a ON a.id = t.account_id WHERE t.category_source <> 'manual'`,
  );
  const cats = await categoryIdByName(db);
  const out: RuleUpdate[] = [];
  for (const r of rows) {
    const rule = pickRule(r.raw_desc, rules);
    const k = classifyKind(r.amount_cents, r.kind, rule);
    const yourCall = r.exclude_reason === BY_YOU_OUT || r.exclude_reason === BY_YOU_IN;
    if (rule?.exclude && !r.excluded && !yourCall) {
      out.push({ id: r.id, exclude: true, kind: k.kind, reason: k.reason ?? "Excluded" });
      continue;
    }
    if (r.excluded) continue;
    const name = rule?.categoryName ?? (isDeposit(r.kind) && k.kind === "charge" ? "Other" : null);
    const categoryId = name ? cats.get(name) ?? null : null;
    if (categoryId !== r.category_id) out.push({ id: r.id, exclude: false, categoryId });
  }
  return out;
}

/** How many transactions "Re-categorize" would change. */
export async function pendingRecategorize(db: Db): Promise<number> {
  return (await planReapply(db)).length;
}

export async function reapplyRules(db: Db): Promise<number> {
  return db.tx(async () => {
    const updates = await planReapply(db);
    for (const u of updates) {
      if (u.exclude) {
        // Not spending any more, so not split either: a later "Counts as spending" must not count it halved.
        await db.exec("UPDATE txns SET kind = ?, excluded = 1, exclude_reason = ?, category_id = NULL, category_source = 'none', split_ways = 1, person_id = NULL WHERE id = ?", [u.kind, u.reason, u.id]);
      } else {
        await db.exec("UPDATE txns SET category_id = ?, category_source = ? WHERE id = ?", [u.categoryId, u.categoryId ? "rule" : "none", u.id]);
      }
    }
    return updates.length;
  });
}

/** One category for several transactions; with `alsoCreateRule`, a rule for each of their merchants. */
export async function setCategoryMany(db: Db, txnIds: number[], categoryId: number, alsoCreateRule: boolean): Promise<void> {
  if (txnIds.length === 0) return;
  await db.tx(async () => {
    const marks = txnIds.map(() => "?").join(",");
    await db.exec(`UPDATE txns SET category_id = ?, category_source = 'manual' WHERE id IN (${marks})`, [categoryId, ...txnIds]);
    if (!alsoCreateRule) return;
    const rows = await db.all<{ raw_desc: string }>(`SELECT raw_desc FROM txns WHERE id IN (${marks})`, txnIds);
    for (const pattern of new Set(rows.map((r) => rulePattern(r.raw_desc)))) await upsertUserRule(db, pattern, categoryId);
  });
  if (alsoCreateRule) await reapplyRules(db);
}

export async function setCategory(db: Db, txnId: number, categoryId: number, alsoCreateRule: boolean): Promise<void> {
  await db.exec("UPDATE txns SET category_id = ?, category_source = 'manual' WHERE id = ?", [categoryId, txnId]);
  if (!alsoCreateRule) return;
  const [row] = await db.all<{ raw_desc: string }>("SELECT raw_desc FROM txns WHERE id = ?", [txnId]);
  await upsertUserRule(db, rulePattern(row.raw_desc), categoryId);
  await reapplyRules(db);
}

/** Your own call on "Counts as spending". Rules never override it (see planReapply). */
export async function setExcluded(db: Db, txnId: number, excluded: boolean): Promise<void> {
  await db.exec("UPDATE txns SET excluded = ?, exclude_reason = ? WHERE id = ?", [excluded, excluded ? BY_YOU_OUT : BY_YOU_IN, txnId]);
}

/** Money received: counts as income, or (switched off) as a transfer from your own money. Never spending. */
export async function setCountsAsIncome(db: Db, txnId: number, income: boolean): Promise<void> {
  await db.exec("UPDATE txns SET kind = ?, excluded = 1, exclude_reason = ?, person_id = NULL WHERE id = ?", [
    income ? "income" : "transfer",
    income ? "Income" : "Not income (you)",
    txnId,
  ]);
}

/** Split charges and refunds evenly (optionally naming who with), or with `null` unsplit them. Other rows are left alone. */
export async function setSplit(db: Db, txnIds: number[], split: { personId: number | null } | null): Promise<void> {
  if (txnIds.length === 0) return;
  const marks = txnIds.map(() => "?").join(",");
  await db.tx(async () => {
    await db.exec(
      `UPDATE txns SET split_ways = ?, person_id = ? WHERE id IN (${marks}) AND kind IN ('charge','refund')`,
      [split ? 2 : 1, split?.personId ?? null, ...txnIds],
    );
  });
}

/** Money in from someone paying me back: not income. `null` makes a repayment income again; other rows stay as they are. Money that went out is left alone. */
export async function setRepayment(db: Db, txnId: number, personId: number | null): Promise<void> {
  if (personId === null) {
    await db.exec("UPDATE txns SET kind = 'income', exclude_reason = 'Income', person_id = NULL WHERE id = ? AND exclude_reason = ?", [txnId, REPAYMENT]);
    return;
  }
  await db.exec(
    `UPDATE txns SET kind = 'transfer', excluded = 1, exclude_reason = ?, person_id = ?
     WHERE id = ? AND amount_cents < 0 AND kind IN ('income','transfer')`,
    [REPAYMENT, personId, txnId],
  );
}
