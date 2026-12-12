import type { TxnKind } from "./types";

/**
 * Rows the statistics read. Only excluded=false rows count as spending; refunds are
 * negative and lower totals. Income rows are excluded from spending and counted apart.
 */
export type Spend = Array<{ txnDate: string; amountCents: number; categoryId: number | null; excluded: boolean; kind?: TxnKind; splitWays?: number }>;

export interface OverviewMonth {
  month: string; // YYYY-MM
  asOf: string; // YYYY-MM-DD: the "today" of the overview
  isComplete: boolean;
  hasPrevious: boolean;
}

const pad = (n: number) => String(n).padStart(2, "0");
export const daysIn = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};
export const prevMonth = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`;
};
const day = (iso: string) => Number(iso.slice(8, 10));
const counted = (spend: Spend) => spend.filter((r) => !r.excluded);
const inMonth = (spend: Spend, month: string, throughDay = 31) =>
  counted(spend).filter((r) => r.txnDate.startsWith(month) && day(r.txnDate) <= throughDay);

/** Months that have at least one counted transaction, oldest first. */
export const monthsWithData = (spend: Spend) => [...new Set(counted(spend).map((r) => r.txnDate.slice(0, 7)))].sort();

/**
 * Spec 5.6 item 1 (owner's choice A): open the latest calendar month with data.
 * A month that has already ended is complete and runs to its last day; the
 * current month runs to its last transaction.
 */
export function pickOverviewMonth(spend: Spend, today: string, month?: string): OverviewMonth | null {
  const months = monthsWithData(spend);
  if (months.length === 0) return null;
  const m = month && months.includes(month) ? month : months[months.length - 1];
  const isComplete = m < today.slice(0, 7);
  const last = inMonth(spend, m).map((r) => r.txnDate).sort().pop()!;
  const asOf = isComplete ? `${m}-${pad(daysIn(m))}` : last;
  return { month: m, asOf, isComplete, hasPrevious: months.includes(prevMonth(m)) };
}

function cumulative(spend: Spend, month: string, days: number): number[] {
  const perDay = new Array(days).fill(0);
  for (const r of inMonth(spend, month, days)) perDay[day(r.txnDate) - 1] += r.amountCents;
  let run = 0;
  return perDay.map((c) => (run += c));
}

export function paceSeries(spend: Spend, month: string, asOf: string): { current: number[]; previous: number[] | null } {
  const prev = prevMonth(month);
  const hasPrev = inMonth(spend, prev).length > 0;
  return {
    current: cumulative(spend, month, day(asOf)),
    previous: hasPrev ? cumulative(spend, prev, daysIn(prev)) : null,
  };
}

export function dailyTotals(spend: Spend, month: string, asOf: string): Array<number | null> {
  const n = daysIn(month);
  const out: Array<number | null> = Array.from({ length: n }, (_, i) => (i < day(asOf) ? 0 : null));
  for (const r of inMonth(spend, month, day(asOf))) out[day(r.txnDate) - 1]! += r.amountCents;
  return out;
}

export interface CategoryTotal { categoryId: number | null; cents: number; deltaVsPrevSameDay: number | null }

function byCategory(rows: Spend): Map<number | null, number> {
  const m = new Map<number | null, number>();
  for (const r of rows) m.set(r.categoryId, (m.get(r.categoryId) ?? 0) + r.amountCents);
  return m;
}

export function categoryTotals(spend: Spend, month: string, asOf: string): CategoryTotal[] {
  const prev = prevMonth(month);
  const hasPrev = inMonth(spend, prev).length > 0;
  const cur = byCategory(inMonth(spend, month, day(asOf)));
  const old = byCategory(inMonth(spend, prev, Math.min(day(asOf), daysIn(prev))));
  return [...cur.entries()]
    .map(([categoryId, cents]) => ({ categoryId, cents, deltaVsPrevSameDay: hasPrev ? cents - (old.get(categoryId) ?? 0) : null }))
    .sort((a, b) => b.cents - a.cents);
}

export function categoryHistory(spend: Spend, categoryId: number | null, endMonth: string, n = 6): Array<{ month: string; cents: number }> {
  const months: string[] = [endMonth];
  while (months.length < n) months.unshift(prevMonth(months[0]));
  return months.map((month) => ({
    month,
    cents: inMonth(spend, month).filter((r) => r.categoryId === categoryId).reduce((a, r) => a + r.amountCents, 0),
  }));
}

/** Money received in the month (kind "income"), up to asOf's day, as a positive number. */
export function monthIncome(spend: Spend, month: string, asOf: string): number {
  return spend
    .filter((r) => r.kind === "income" && r.txnDate.startsWith(month) && day(r.txnDate) <= day(asOf))
    .reduce((a, r) => a - r.amountCents, 0);
}

/** Whether any money received has been imported (so Income and Net are worth showing). */
export const hasIncome = (spend: Spend) => spend.some((r) => r.kind === "income");
