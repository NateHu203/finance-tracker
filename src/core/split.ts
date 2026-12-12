import type { Spend } from "./stats";
import type { TxnKind } from "./types";

/** "mine": totals count only my share of split transactions. "full": the whole amounts. */
export type ShareMode = "mine" | "full";

/** exclude_reason of money in that is someone paying me back. */
export const REPAYMENT = "Repayment";

/** My part of an amount split evenly `ways` ways. Any odd cent is mine, so my spending is never understated. */
export function myShareCents(amountCents: number, ways: number): number {
  if (ways <= 1) return amountCents;
  return amountCents - Math.floor(amountCents / ways) * (ways - 1);
}

export function applyShare(spend: Spend, mode: ShareMode): Spend {
  if (mode === "full") return spend;
  return spend.map((r) => (r.splitWays && r.splitWays > 1 && (r.kind === "charge" || r.kind === "refund") ? { ...r, amountCents: myShareCents(r.amountCents, r.splitWays) } : r));
}

/** A transaction that names a person: split with them, or a repayment from them. */
export interface SplitRow {
  personId: number;
  personName: string;
  txnDate: string;
  amountCents: number;
  splitWays: number;
  kind: TxnKind;
  excluded: boolean;
  excludeReason: string | null;
}

export interface PersonSummary {
  personId: number;
  name: string;
  /** Split charges and refunds with them in the month. */
  monthCount: number;
  togetherCents: number;
  theirPartCents: number;
  theirPartAllCents: number;
  /** Repayments from them, all time, as a positive number. */
  paidBackCents: number;
  owesCents: number;
}

const isSplit = (r: SplitRow) => r.splitWays > 1 && (r.kind === "charge" || r.kind === "refund") && !r.excluded;
const isRepayment = (r: SplitRow) => r.excludeReason === REPAYMENT;

/** One person's all-time totals (whatever the month), or null if no row names them. */
export function personBalance(rows: SplitRow[], personId: number): PersonSummary | null {
  const theirs = rows.filter((r) => r.personId === personId);
  if (theirs.length === 0) return null;
  const p = { personId, name: theirs[0].personName, monthCount: 0, togetherCents: 0, theirPartCents: 0, theirPartAllCents: 0, paidBackCents: 0, owesCents: 0 };
  for (const r of theirs) {
    if (isSplit(r)) p.theirPartAllCents += r.amountCents - myShareCents(r.amountCents, r.splitWays);
    else if (isRepayment(r)) p.paidBackCents -= r.amountCents;
  }
  return { ...p, owesCents: p.theirPartAllCents - p.paidBackCents };
}

/** People with a split in `month` or a balance either way; most owed first, then by name. */
export function peopleSummary(rows: SplitRow[], month: string): PersonSummary[] {
  const by = new Map<number, PersonSummary>();
  for (const r of rows) {
    const p = by.get(r.personId) ?? {
      personId: r.personId, name: r.personName, monthCount: 0, togetherCents: 0, theirPartCents: 0,
      theirPartAllCents: 0, paidBackCents: 0, owesCents: 0,
    };
    if (isSplit(r)) {
      const theirs = r.amountCents - myShareCents(r.amountCents, r.splitWays);
      p.theirPartAllCents += theirs;
      if (r.txnDate.startsWith(month)) {
        p.monthCount += 1;
        p.togetherCents += r.amountCents;
        p.theirPartCents += theirs;
      }
    } else if (isRepayment(r)) {
      p.paidBackCents -= r.amountCents;
    }
    by.set(r.personId, p);
  }
  return [...by.values()]
    .map((p) => ({ ...p, owesCents: p.theirPartAllCents - p.paidBackCents }))
    .filter((p) => p.monthCount > 0 || p.owesCents !== 0)
    .sort((a, b) => b.owesCents - a.owesCents || a.name.localeCompare(b.name));
}

/** For the rows in view: the other person's part of each split, added up per person (null: split with no one named), largest first. */
export function splitTotals(
  rows: Array<{ amountCents: number; splitWays: number; personName: string | null; excluded: boolean }>,
): Array<{ name: string | null; theirCents: number; count: number }> {
  const by = new Map<string | null, { name: string | null; theirCents: number; count: number }>();
  for (const r of rows) {
    if (r.splitWays <= 1 || r.excluded) continue;
    const p = by.get(r.personName) ?? { name: r.personName, theirCents: 0, count: 0 };
    p.theirCents += r.amountCents - myShareCents(r.amountCents, r.splitWays);
    p.count += 1;
    by.set(r.personName, p);
  }
  return [...by.values()].sort((a, b) => b.theirCents - a.theirCents);
}
