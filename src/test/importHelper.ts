import { buildPreview } from "@/core/dedupe";
import type { ParsedStatement, ParsedTxn, StatementAccount } from "@/core/types";
import { migrate, type Db } from "@/db/db";
import { commitImport } from "@/db/importer";
import { existingShas, existingTxns, loadRules } from "@/db/repo";
import { openTestDb } from "@/db/sqliteTest";

/** One statement's rows: [date, cents, statement text]. Lines count up from 14 on page 2. */
export const ROBINHOOD: StatementAccount = { source: "robinhood_card", last4: null, kind: "credit_card" };
export const BOA_CHECKING: StatementAccount = { source: "boa_deposit", last4: null, kind: "checking" };

export function statement(rows: Array<[string, number, string]>, account: StatementAccount = ROBINHOOD): ParsedStatement {
  const txns: ParsedTxn[] = rows.map(([txnDate, amountCents, rawDesc], i) => ({ txnDate, amountCents, rawDesc, page: 2, line: 14 + i, ordinal: i }));
  return { account, periodStart: txns[0].txnDate, periodEnd: txns[txns.length - 1].txnDate, txns };
}

/** Imports through the real preview and commit, as the dialog does. */
export async function importFile(db: Db, name: string, parsed: ParsedStatement) {
  const preview = buildPreview({ parsed, sha256: name, existingShas: await existingShas(db), existing: await existingTxns(db), rules: await loadRules(db) });
  return commitImport(db, { preview, parsed, file: { name, sha256: name, storedPath: `/s/${name}` }, merchantChoices: {}, uncertainChoices: {} });
}

export async function freshDb(): Promise<Db> {
  const db = openTestDb();
  await migrate(db);
  return db;
}
