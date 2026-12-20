import { parseAmount } from "../money";
import { parseStatementDate } from "../dates";
import type { ParsedStatement, ParsedTxn } from "../types";
import { lastFour } from "./accountNumber";
import { NOT_A_STATEMENT, UnsupportedFileError } from "./errors";
import type { PdfLine } from "./pdf";

const DOESNT_ADD_UP = "The transactions on this statement don't add up to its totals, so it can't be read reliably.";
const DATE = /^\d{2}\/\d{2}\/\d{2}$/;
const MONEY = /^-?\$?-?[\d,]+\.\d{2}$/;
const LONG_DATE = "([A-Z][a-z]+ \\d{1,2}, \\d{4})";

export const looksLikeBoaPdf = (lines: PdfLine[]) => {
  const text = lines.map((l) => l.text).join("\n");
  return /Bank of America/i.test(text) && /^Account summary$/im.test(text) && /^Ending balance on /im.test(text);
};

/** The money amount ending a summary line, e.g. "Ending balance on November 23, 2026 $12,762.32". */
const balance = (lines: PdfLine[], label: RegExp) => {
  const l = lines.find((x) => label.test(x.text));
  const last = l?.parts[l.parts.length - 1]?.s;
  if (!last || !MONEY.test(last)) throw new UnsupportedFileError(NOT_A_STATEMENT);
  return parseAmount(last);
};

/**
 * Bank of America checking statement (PDF). Page 1 has the period and the
 * account summary; the transactions are tables headed "Date Description Amount",
 * each ending in a "Total ..." line. A description can wrap onto the next line.
 * BoA shows money out as negative; we flip it so money out is positive.
 * Every table must add up to its total, and all rows to the change in balance:
 * a table this reader doesn't know (e.g. checks) shows up as a mismatch and the
 * file is refused rather than imported half-way.
 */
export function parseBoaPdf(lines: PdfLine[]): ParsedStatement {
  const period = lines.map((l) => l.text.match(new RegExp(`for ${LONG_DATE} to ${LONG_DATE}`))).find(Boolean);
  if (!period) throw new UnsupportedFileError(NOT_A_STATEMENT);
  const anyYear = { start: "2000-01-01", end: "2100-01-01" };
  const periodStart = parseStatementDate(period[1], anyYear);
  const periodEnd = parseStatementDate(period[2], anyYear);
  const begin = balance(lines, /^Beginning balance on /);
  const end = balance(lines, /^Ending balance on /);

  const txns: ParsedTxn[] = [];
  const boaCents: number[] = []; // as BoA prints them: money in positive
  let inTable = false;
  let descX = 0;
  let tableSum = 0;
  let last: { t: ParsedTxn; l: PdfLine } | null = null;
  for (const l of lines) {
    if (/^Date Description Amount$/.test(l.text)) {
      // Repeated under a "- continued" heading when a table runs onto the next page: same table, same sum.
      if (!inTable) tableSum = 0;
      inTable = true;
      descX = l.parts[1].x;
      last = null;
      continue;
    }
    if (!inTable) continue;
    const first = l.parts[0];
    const amount = l.parts[l.parts.length - 1].s;
    if (/^Total /.test(l.text)) {
      if (!MONEY.test(amount) || parseAmount(amount) !== tableSum) throw new UnsupportedFileError(DOESNT_ADD_UP);
      inTable = false;
      continue;
    }
    if (DATE.test(first.s) && l.parts.length >= 3 && MONEY.test(amount)) {
      const cents = parseAmount(amount);
      tableSum += cents;
      boaCents.push(cents);
      const t: ParsedTxn = {
        txnDate: parseStatementDate(first.s, anyYear),
        amountCents: -cents,
        rawDesc: l.parts.slice(1, -1).map((p) => p.s).join(" "),
        page: l.page,
        line: l.line,
        ordinal: txns.length,
      };
      txns.push(t);
      last = { t, l };
      continue;
    }
    // A wrapped description: the very next line, same page, only text in the description column.
    if (last && l.page === last.l.page && l.line === last.l.line + 1 && Math.abs(first.x - descX) <= 4 && !MONEY.test(amount)) {
      last.t.rawDesc += ` ${l.text}`;
      last = { t: last.t, l };
    }
  }
  if (inTable || begin + boaCents.reduce((a, b) => a + b, 0) !== end) throw new UnsupportedFileError(DOESNT_ADD_UP);
  // Page 1 names the product, e.g. "Your Bank of America Advantage Savings" or "Your Adv Plus Banking".
  const savings = lines.some((l) => l.page === 1 && /^Your Bank of America\b.*\bSavings\b/.test(l.text));
  return { account: { source: "boa_deposit", last4: lastFour(lines), kind: savings ? "savings" : "checking" }, periodStart, periodEnd, txns };
}
