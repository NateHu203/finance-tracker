import Papa from "papaparse";
import { parseAmount } from "../money";
import { parseStatementDate } from "../dates";
import type { ParsedStatement, ParsedTxn, StatementAccount } from "../types";
import type { PdfLine } from "./pdf";
import { NO_TRANSACTIONS, NOT_A_STATEMENT, UnsupportedFileError } from "./errors";

/** Robinhood files print no card number. */
const ROBINHOOD: StatementAccount = { source: "robinhood_card", last4: null, kind: "credit_card" };

/*
 * Robinhood Gold card: the CSV export and the monthly PDF statement are both read
 * (each built from a real sample kept out of git).
 */

const DOESNT_ADD_UP = "The transactions on this statement don't add up to its balances, so it can't be read reliably.";
const SHORT_DATE = /^\d{2}\/\d{2}$/;
const CARD_MONEY = /^\$?([\d,]+\.\d{2})(-)?$/;
const cardCents = (s: string) => {
  const m = s.match(CARD_MONEY)!;
  return (m[2] ? -1 : 1) * parseAmount(m[1]);
};

/** The value printed after a summary label on page 1, e.g. "Previous Balance $244.35". */
const summaryValue = (lines: PdfLine[], label: RegExp) => {
  for (const l of lines) {
    const i = l.parts.findIndex((p) => label.test(p.s));
    if (i >= 0 && l.parts[i + 1]) return l.parts[i + 1].s;
  }
  throw new UnsupportedFileError(NOT_A_STATEMENT);
};

/**
 * Robinhood Gold card statement (PDF). Rows read "Tran Date, Post Date, Reference
 * Number, Transaction Description, Amount"; payments and credits end in "-".
 * Interest is its own dated row. Dates have no year: it comes from the billing
 * cycle. Previous balance plus every row must equal the new balance, otherwise
 * the file is refused.
 */
export function parseRobinhoodPdf(lines: PdfLine[]): ParsedStatement {
  const isStatement = lines.some((l) => /robinhood/i.test(l.text)) && lines.some((l) => /^Statement Closing Date/.test(l.text));
  if (!isStatement) {
    if (lines.some((l) => /robinhood/i.test(l.text))) throw new UnsupportedFileError(ROBINHOOD_NOT_YET);
    throw new UnsupportedFileError(NOT_A_STATEMENT);
  }
  const anyYear = { start: "2000-01-01", end: "2100-01-01" };
  const closing = parseStatementDate(summaryValue(lines, /^Statement Closing Date$/), anyYear);
  const days = Number(summaryValue(lines, /^Days in Billing Cycle$/));
  const cycleStart = new Date(Date.parse(`${closing}T00:00:00Z`) - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  const cycle = { start: cycleStart, end: closing };
  const previous = parseAmount(summaryValue(lines, /^Previous Balance$/));
  const newBalance = parseAmount(summaryValue(lines, /^= New Balance$/));

  const txns: ParsedTxn[] = [];
  let descX: number | null = null;
  for (const l of lines) {
    const header = l.parts.find((p) => p.s === "Transaction Description");
    if (header) descX = header.x;
    const [tran, post] = l.parts;
    const amount = l.parts[l.parts.length - 1].s;
    if (!SHORT_DATE.test(tran.s) || !post || !SHORT_DATE.test(post.s) || !CARD_MONEY.test(amount) || l.parts.length < 4) continue;
    const cents = cardCents(amount);
    if (cents === 0) continue; // e.g. "Interest Charge on Cash Advances 0.00"
    const from = descX ?? 0;
    const desc = l.parts.slice(2, -1).filter((p) => p.x >= from - 3).map((p) => p.s);
    txns.push({ txnDate: parseStatementDate(tran.s, cycle), amountCents: cents, rawDesc: desc.join(" "), page: l.page, line: l.line, ordinal: txns.length });
  }
  if (txns.length === 0) throw new UnsupportedFileError(NO_TRANSACTIONS);
  if (previous + txns.reduce((a, t) => a + t.amountCents, 0) !== newBalance) throw new UnsupportedFileError(DOESNT_ADD_UP);

  const earliest = txns.map((t) => t.txnDate).sort()[0];
  return { account: ROBINHOOD, periodStart: earliest < cycleStart ? earliest : cycleStart, periodEnd: closing, txns };
}

const ROBINHOOD_NOT_YET = "This Robinhood PDF isn't a card statement. Export the CSV from Robinhood instead.";

const CSV_COLUMNS = ["date", "amount", "points", "balance", "status", "type", "merchant", "description"] as const;
type CsvColumn = (typeof CSV_COLUMNS)[number];

/** Where each column we need sits in this header, or null if one is missing. Later exports add columns (Time, Cardholder), so match by name. */
function csvColumns(header: string[]): Record<CsvColumn, number> | null {
  const names = header.map((h) => h.trim().toLowerCase());
  const at = Object.fromEntries(CSV_COLUMNS.map((c) => [c, names.indexOf(c)])) as Record<CsvColumn, number>;
  return CSV_COLUMNS.every((c) => at[c] >= 0) ? at : null;
}

/** The Gold Card export never names Robinhood; its columns do. */
export const looksLikeRobinhoodCsv = (text: string) => {
  const header = Papa.parse<string[]>(text.replace(/^\uFEFF/, "").trimStart().split(/\r?\n/, 1)[0] ?? "").data[0] ?? [];
  return csvColumns(header) !== null;
};

/** Robinhood's Merchant column, tidied; undefined when it's mangled (e.g. "McDonald__", "Riot* An6r47"). */
function merchantName(raw: string | undefined): string | undefined {
  const m = raw?.trim();
  if (!m || /[_*]/.test(m)) return undefined;
  if (m !== m.toUpperCase()) return m;
  return m
    .split(/\s+/)
    .map((w) => (w.replace(/[^A-Z]/g, "").length <= 2 ? w : w[0] + w.slice(1).toLowerCase()))
    .join(" ");
}

const isoDate = (s: string) => {
  const m = s.trim().match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (!m) throw new UnsupportedFileError(NOT_A_STATEMENT);
  return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
};

/**
 * Robinhood Gold Card CSV export, newest first, with columns Date, Amount,
 * Points, Balance, Status, Type, Merchant, Description (newer exports add Time
 * and Cardholder, and write dates 2026-12-04 instead of 2026/12/04).
 * Purchases are positive and payments negative, which is already our sign.
 * Many posted rows leave Amount blank; the running Balance gives it
 * (this row's balance minus the next older row's). Pending rows are skipped:
 * they have no balance and come back later as posted rows. If a balance
 * disagrees with an amount the file is refused rather than guessed at.
 */
export function parseRobinhoodCsv(text: string): ParsedStatement {
  const rows = Papa.parse<string[]>(text.replace(/^﻿/, ""), { skipEmptyLines: false }).data;
  const col = csvColumns(rows[0] ?? []);
  if (!col) throw new UnsupportedFileError(NOT_A_STATEMENT);

  type Row = { line: number; date: string; amount: number | null; balance: number | null; desc: string; merchant?: string };
  const posted: Row[] = [];
  rows.slice(1).forEach((r, i) => {
    const [date, amount, balance, status, merchant, description] = [r[col.date], r[col.amount], r[col.balance], r[col.status], r[col.merchant], r[col.description]];
    if (!date?.trim() || status?.trim().toLowerCase() !== "posted") return;
    posted.push({
      line: i + 2,
      date: isoDate(date),
      amount: amount?.trim() ? parseAmount(amount) : null,
      balance: balance?.trim() ? parseAmount(balance) : null,
      desc: description?.trim() || merchant?.trim() || "",
      merchant: merchantName(merchant),
    });
  });
  if (posted.length === 0) throw new UnsupportedFileError(NO_TRANSACTIONS);

  const txns: ParsedTxn[] = posted.map((row, i) => {
    const older = posted[i + 1];
    const fromBalance = row.balance !== null && older?.balance != null ? row.balance - older.balance : null;
    if (row.amount !== null && fromBalance !== null && row.amount !== fromBalance) {
      throw new UnsupportedFileError(`The balance on line ${row.line} doesn't match its amount, so this file can't be read reliably.`);
    }
    const amountCents = row.amount ?? fromBalance;
    if (amountCents === null) throw new UnsupportedFileError(`Line ${row.line} has no amount, and there's no earlier balance to work it out from.`);
    return { txnDate: row.date, amountCents, rawDesc: row.desc, ...(row.merchant ? { merchant: row.merchant } : {}), page: null, line: row.line, ordinal: i };
  });

  const dates = txns.map((t) => t.txnDate).sort();
  return { account: ROBINHOOD, periodStart: dates[0], periodEnd: dates[dates.length - 1], txns };
}
