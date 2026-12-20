import Papa from "papaparse";
import { parseAmount } from "../money";
import { parseStatementDate } from "../dates";
import type { ParsedStatement, ParsedTxn } from "../types";
import { NO_TRANSACTIONS, NOT_A_STATEMENT, UnsupportedFileError } from "./errors";

const HEADER = /^Date,Description,Amount,Running Bal\.?/i;

export const looksLikeBoaCsv = (text: string) => text.split(/\r?\n/).some((l) => HEADER.test(l.trim()));

/**
 * Bank of America checking export: a summary block, a blank line, then
 * "Date,Description,Amount,Running Bal.". BoA shows money out as negative;
 * we flip it so money out is positive.
 */
export function parseBoaCsv(text: string): ParsedStatement {
  const lines = text.split(/\r?\n/);
  const headerIdx = lines.findIndex((l) => HEADER.test(l.trim()));
  if (headerIdx < 0) throw new UnsupportedFileError(NOT_A_STATEMENT);

  const rows = Papa.parse<string[]>(lines.slice(headerIdx + 1).join("\n"), { skipEmptyLines: false }).data;
  const anyYear = { start: "2000-01-01", end: "2100-01-01" };
  const txns: ParsedTxn[] = [];
  rows.forEach((row, i) => {
    const [date, desc, amount] = row;
    if (!date?.trim() || !amount?.trim()) return; // blank line or the balance row
    txns.push({
      txnDate: parseStatementDate(date, anyYear),
      amountCents: -parseAmount(amount),
      rawDesc: desc.trim(),
      page: null,
      line: headerIdx + 2 + i,
      ordinal: txns.length,
    });
  });
  if (txns.length === 0) throw new UnsupportedFileError(NO_TRANSACTIONS);

  const dates = txns.map((t) => t.txnDate).sort();
  // The export prints no account number; it is filed as checking (spec: CSVs default to checking).
  return { account: { source: "boa_deposit", last4: null, kind: "checking" }, periodStart: dates[0], periodEnd: dates[dates.length - 1], txns };
}
