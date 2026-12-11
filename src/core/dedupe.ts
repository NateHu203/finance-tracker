import { descriptionKey, normalizeMerchant } from "./merchant";
import { classifyKind, pickRule } from "./rules";
import type { AccountKind, AccountName, ParsedStatement, ParsedTxn, Rule, TxnKind } from "./types";

export interface ExistingTxn {
  id: number;
  accountName: AccountName;
  txnDate: string;
  amountCents: number;
  descKey: string;
}

export interface PlannedTxn extends ParsedTxn {
  merchant: string;
  descKey: string;
  kind: TxnKind;
  excluded: boolean;
  reason: string | null;
  categoryName: string | null;
}

export interface ImportPreview {
  alreadyImported: boolean;
  newTxns: PlannedTxn[];
  duplicates: Array<{ parsed: ParsedTxn; existingId: number }>;
  uncertain: Array<{ parsed: PlannedTxn; candidates: number[] }>;
  excludedCount: number;
  newMerchants: Array<{ merchant: string; rawDesc: string; amountCents: number }>;
}

export const accountKind = (name: AccountName): AccountKind => (name === "BoA Checking" ? "checking" : "credit_card");

function plan(p: ParsedTxn, account: AccountKind, rules: Rule[]): PlannedTxn & { matched: boolean } {
  const rule = pickRule(p.rawDesc, rules);
  const k = classifyKind(p.amountCents, account, rule);
  let categoryName: string | null = null;
  if (!k.excluded) categoryName = rule?.categoryName ?? (account === "checking" && k.kind === "charge" ? "Other" : null);
  return {
    ...p,
    merchant: p.merchant ?? normalizeMerchant(p.rawDesc),
    descKey: descriptionKey(p.rawDesc),
    kind: k.kind,
    excluded: k.excluded,
    reason: k.reason,
    categoryName,
    matched: rule !== null,
  };
}

/**
 * Spec 5.3. A parsed row is a duplicate of an existing one with the same
 * account, transaction date, amount and description key. Each existing row
 * matches at most one parsed row, taken in file order, so two identical
 * coffees on one day stay two. Same account/date/amount but a different
 * description goes to `uncertain` for the user to decide.
 */
export function buildPreview(input: {
  parsed: ParsedStatement;
  sha256: string;
  existingShas: Set<string>;
  existing: ExistingTxn[];
  rules: Rule[];
}): ImportPreview {
  const empty: ImportPreview = { alreadyImported: false, newTxns: [], duplicates: [], uncertain: [], excludedCount: 0, newMerchants: [] };
  if (input.existingShas.has(input.sha256)) return { ...empty, alreadyImported: true };

  const { parsed, rules } = input;
  const account = accountKind(parsed.accountName);
  const pool = input.existing.filter((e) => e.accountName === parsed.accountName);
  const used = new Set<number>();
  const out = { ...empty, newTxns: [] as PlannedTxn[], duplicates: [] as ImportPreview["duplicates"], uncertain: [] as ImportPreview["uncertain"] };
  const merchants = new Map<string, ImportPreview["newMerchants"][number]>();

  for (const p of [...parsed.txns].sort((a, b) => a.ordinal - b.ordinal)) {
    const { matched, ...planned } = plan(p, account, rules);
    const sameDay = pool.filter((e) => !used.has(e.id) && e.txnDate === p.txnDate && e.amountCents === p.amountCents);
    const exact = sameDay.find((e) => e.descKey === planned.descKey);
    if (exact) {
      used.add(exact.id);
      out.duplicates.push({ parsed: p, existingId: exact.id });
      continue;
    }
    if (sameDay.length > 0) {
      out.uncertain.push({ parsed: planned, candidates: sameDay.map((e) => e.id) });
      continue;
    }
    out.newTxns.push(planned);
    if (planned.excluded) out.excludedCount++;
    else if (!matched && !merchants.has(planned.merchant)) {
      merchants.set(planned.merchant, { merchant: planned.merchant, rawDesc: p.rawDesc, amountCents: p.amountCents });
    }
  }
  return { ...out, newMerchants: [...merchants.values()] };
}
