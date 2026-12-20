import { buildPreview } from "@/core/dedupe";
import type { ParsedStatement, ParsedTxn, StatementAccount } from "@/core/types";
import { migrate, type Db } from "@/db/db";
import { commitImport } from "@/db/importer";
import { matchAccount } from "@/core/accounts";
import { existingShas, existingTxns, listAccounts, loadRules } from "@/db/repo";
import { openTestDb } from "@/db/sqliteTest";

/** One statement's rows: [date, cents, statement text]. Lines count up from 14 on page 2. */
export const ROBINHOOD: StatementAccount = { source: "robinhood_card", last4: null, kind: "credit_card" };
export const BOA_CHECKING: StatementAccount = { source: "boa_deposit", last4: null, kind: "checking" };

export function statement(rows: Array<[string, number, string]>, account: StatementAccount = ROBINHOOD): ParsedStatement {
  const txns: ParsedTxn[] = rows.map(([txnDate, amountCents, rawDesc], i) => ({ txnDate, amountCents, rawDesc, page: 2, line: 14 + i, ordinal: i }));
  return { account, periodStart: txns[0].txnDate, periodEnd: txns[txns.length - 1].txnDate, txns };
}

/** The account a statement goes into, as the import dialog finds it. Tests never hit the ask step. */
export async function resolveAccount(db: Db, parsed: ParsedStatement) {
  const accounts = await listAccounts(db);
  const m = matchAccount(parsed.account, accounts);
  if ("ask" in m) throw new Error("importFile: this statement would ask which account");
  return { id: m.accountId, kind: accounts.find((a) => a.id === m.accountId)!.kind, addLast4: m.addLast4 };
}

/** Imports through the real match, preview and commit, as the dialog does. */
export async function importFile(db: Db, name: string, parsed: ParsedStatement) {
  const account = await resolveAccount(db, parsed);
  const preview = buildPreview({ parsed, account, sha256: name, existingShas: await existingShas(db), existing: await existingTxns(db), rules: await loadRules(db) });
  return commitImport(db, {
    preview, parsed, accountId: account.id, addLast4: account.addLast4,
    file: { name, sha256: name, storedPath: `/s/${name}` }, merchantChoices: {}, uncertainChoices: {},
  });
}

export async function freshDb(): Promise<Db> {
  const db = openTestDb();
  await migrate(db);
  return db;
}
