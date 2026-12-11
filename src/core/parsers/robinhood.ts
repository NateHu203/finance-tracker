import Papa from "papaparse";
import { parseAmount } from "../money";
import type { ParsedStatement, ParsedTxn } from "../types";
import { NO_TRANSACTIONS, NOT_A_STATEMENT, UnsupportedFileError } from "./errors";

/*
 * The CSV export is read (built from a real sample kept out of git).
 * The PDF statement is still BLOCKED on a sample: a Robinhood PDF is recognised
 * but not read, so nothing is imported half-way and the user gets a clear message.
 */

const ROBINHOOD_NOT_YET = "Robinhood PDF statements can't be read yet. Export the CSV from Robinhood instead.";

export async function parseRobinhoodPdf(bytes: Uint8Array): Promise<ParsedStatement> {
  const text = await pdfText(bytes);
  if (/robinhood/i.test(text)) throw new UnsupportedFileError(ROBINHOOD_NOT_YET);
  throw new UnsupportedFileError(NOT_A_STATEMENT);
}

const CSV_HEADER = /^Date,Amount,Points,Balance,Status,Type,Merchant,Description/i;

/** The Gold Card export never names Robinhood; its columns do. */
export const looksLikeRobinhoodCsv = (text: string) => CSV_HEADER.test(text.trimStart().split(/\r?\n/, 1)[0] ?? "");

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
  const m = s.trim().match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (!m) throw new UnsupportedFileError(NOT_A_STATEMENT);
  return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
};

/**
 * Robinhood Gold Card CSV export, newest first:
 * Date,Amount,Points,Balance,Status,Type,Merchant,Description.
 * Purchases are positive and payments negative, which is already our sign.
 * Many posted rows leave Amount blank; the running Balance gives it
 * (this row's balance minus the next older row's). Pending rows are skipped:
 * they have no balance and come back later as posted rows. If a balance
 * disagrees with an amount the file is refused rather than guessed at.
 */
export function parseRobinhoodCsv(text: string): ParsedStatement {
  const rows = Papa.parse<string[]>(text.replace(/^﻿/, ""), { skipEmptyLines: false }).data;
  if (!CSV_HEADER.test((rows[0] ?? []).join(","))) throw new UnsupportedFileError(NOT_A_STATEMENT);

  type Row = { line: number; date: string; amount: number | null; balance: number | null; desc: string; merchant?: string };
  const posted: Row[] = [];
  rows.slice(1).forEach((r, i) => {
    const [date, amount, , balance, status, , merchant, description] = r;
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
  return { accountName: "Robinhood Gold", periodStart: dates[0], periodEnd: dates[dates.length - 1], txns };
}

/** Text items with page and y position, grouped into lines per page. */
export async function pdfLines(bytes: Uint8Array): Promise<Array<{ page: number; line: number; text: string }>> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const out: Array<{ page: number; line: number; text: string }> = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const content = await (await doc.getPage(p)).getTextContent();
    const rows = new Map<number, Array<{ x: number; s: string }>>();
    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const y = Math.round(item.transform[5]);
      const key = [...rows.keys()].find((k) => Math.abs(k - y) <= 2) ?? y;
      rows.set(key, [...(rows.get(key) ?? []), { x: item.transform[4], s: item.str }]);
    }
    [...rows.entries()]
      .sort((a, b) => b[0] - a[0])
      .forEach(([, parts], i) => {
        out.push({ page: p, line: i + 1, text: parts.sort((a, b) => a.x - b.x).map((q) => q.s).join(" ") });
      });
  }
  return out;
}

const pdfText = async (bytes: Uint8Array) => (await pdfLines(bytes)).map((l) => l.text).join("\n");
