import { dayNum } from "./dates";
import { descriptionKey, normalizeMerchant } from "./merchant";
import { isDeposit } from "./accounts";
import { classifyKind, pickRule } from "./rules";
import type { AccountKind, ParsedStatement, ParsedTxn, Rule, TxnKind } from "./types";

export interface ExistingTxn {
  id: number;
  accountId: number;
  txnDate: string;
  amountCents: number;
  descKey: string;
  rawDesc: string;
  /** Periods of the statements this row came from; a pairing across days must fall inside one. */
  coverage?: Array<[start: string, end: string]>;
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

function plan(p: ParsedTxn, account: AccountKind, rules: Rule[]): PlannedTxn & { matched: boolean } {
  const rule = pickRule(p.rawDesc, rules);
  const k = classifyKind(p.amountCents, account, rule);
  let categoryName: string | null = null;
  if (!k.excluded) categoryName = rule?.categoryName ?? (isDeposit(account) && k.kind === "charge" ? "Other" : null);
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
const NEAR_DAYS = 3;
/** Letters and digits only: "KITCHENBrookline MA" and "KITCHEN Brookline MA" read the same. */
const compact = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

export function buildPreview(input: {
  parsed: ParsedStatement;
  /** The account the statement was matched to (see matchAccount). */
  account: { id: number; kind: AccountKind };
  sha256: string;
  existingShas: Set<string>;
  existing: ExistingTxn[];
  rules: Rule[];
}): ImportPreview {
  const empty: ImportPreview = { alreadyImported: false, newTxns: [], duplicates: [], uncertain: [], excludedCount: 0, newMerchants: [] };
  if (input.existingShas.has(input.sha256)) return { ...empty, alreadyImported: true };

  const { parsed, rules } = input;
  const account = input.account.kind;
  const pool = input.existing.filter((e) => e.accountId === input.account.id);
  const used = new Set<number>();
  const out = { ...empty, newTxns: [] as PlannedTxn[], duplicates: [] as ImportPreview["duplicates"], uncertain: [] as ImportPreview["uncertain"] };
  const merchants = new Map<string, ImportPreview["newMerchants"][number]>();

  const planned = [...parsed.txns].sort((a, b) => a.ordinal - b.ordinal).map((p) => ({ p, ...plan(p, account, rules) }));
  const sameText = (e: ExistingTxn, x: (typeof planned)[number]) => e.descKey === x.descKey || compact(e.rawDesc) === compact(x.p.rawDesc);

  // Pair each row with an earlier import of the same charge: same amount and text, dated at
  // most NEAR_DAYS apart (a CSV and a PDF can date one charge differently). Rows on different
  // days only pair where the two files overlap: the earlier row lies in this file's period, or
  // this row lies in the period of a file that holds the earlier one. So last month's coffee on
  // the 30th never swallows this month's on the 1st. Closest pairs win, and each existing row
  // pairs once, so repeat purchases at the same price stay apart.
  const inside = (d: string, a: string, b: string) => d >= a && d <= b;
  const overlaps = (e: ExistingTxn, d: string) =>
    inside(e.txnDate, parsed.periodStart, parsed.periodEnd) || (e.coverage ?? []).some(([a, b]) => inside(d, a, b));
  const pairs: Array<{ i: number; e: ExistingTxn; gap: number }> = [];
  planned.forEach((x, i) => {
    for (const e of pool) {
      const gap = Math.abs(dayNum(e.txnDate) - dayNum(x.p.txnDate));
      if (e.amountCents !== x.p.amountCents || gap > NEAR_DAYS || !sameText(e, x)) continue;
      if (gap > 0 && !overlaps(e, x.p.txnDate)) continue;
      pairs.push({ i, e, gap });
    }
  });
  pairs.sort((a, b) => a.gap - b.gap || a.i - b.i);
  const pairedWith = new Map<number, number>();
  for (const { i, e } of pairs) {
    if (pairedWith.has(i) || used.has(e.id)) continue;
    pairedWith.set(i, e.id);
    used.add(e.id);
  }

  planned.forEach(({ p, matched, ...rest }, i) => {
    const existingId = pairedWith.get(i);
    if (existingId !== undefined) {
      out.duplicates.push({ parsed: p, existingId });
      return;
    }
    const sameDay = pool.filter((e) => !used.has(e.id) && e.txnDate === p.txnDate && e.amountCents === p.amountCents);
    if (sameDay.length > 0) {
      out.uncertain.push({ parsed: rest, candidates: sameDay.map((e) => e.id) });
      return;
    }
    out.newTxns.push(rest);
    if (rest.excluded) out.excludedCount++;
    else if (!matched && !merchants.has(rest.merchant)) {
      merchants.set(rest.merchant, { merchant: rest.merchant, rawDesc: p.rawDesc, amountCents: p.amountCents });
    }
  });
  return { ...out, newMerchants: [...merchants.values()] };
}
