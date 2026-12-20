import { parseAmount } from "../money";
import { parseStatementDate } from "../dates";
import type { ParsedStatement, ParsedTxn } from "../types";
import { lastFour } from "./accountNumber";
import { NOT_A_STATEMENT, UnsupportedFileError } from "./errors";
import type { PdfLine } from "./pdf";

const DOESNT_ADD_UP = "The transactions on this statement don't add up to its totals, so it can't be read reliably.";
const DAY = /^\d{2}\/\d{2}$/;
const MONEY = /^-?\$?-?[\d,]+\.\d{2}$/;

/** The amount ending a line, with any "-" or "$" printed apart from it joined on ("-$ 50.00" → "-$50.00"). */
const lastAmount = (l: PdfLine) => l.parts[l.parts.length - 1]?.s.replace(/\s+/g, "") ?? "";
/** Money with its sign; a "-" counts only from fromX on, so a dash inside a description isn't taken for one. */
const signed = (l: PdfLine, amount: string, fromX = 0) => {
  const cents = Math.abs(parseAmount(amount));
  return amount.startsWith("-") || l.parts.some((p) => p.x >= fromX && (p.s === "-" || p.s === "-$")) ? -cents : cents;
};

export const looksLikeBoaCardPdf = (lines: PdfLine[]) => {
  const text = lines.map((l) => l.text).join("\n");
  return /Bank of America/i.test(text) && /^Account Summary\/Payment Information$/m.test(text) && /^Statement Closing Date /m.test(text);
};

/** A signed summary amount, e.g. "Payments and Other Credits -$ 50.00" → -5000. */
function summary(lines: PdfLine[], label: RegExp): number {
  const l = lines.find((x) => label.test(x.text));
  const last = l ? lastAmount(l) : "";
  if (!l || !MONEY.test(last)) throw new UnsupportedFileError(NOT_A_STATEMENT);
  return signed(l, last);
}

/**
 * Bank of America credit card statement (PDF). Page 1 has the account summary
 * (Previous Balance … New Balance Total) and the period, printed
 * "October 12 - November 11, 2026". The transactions sit in sections
 * (payments, purchases, fees, interest), each closed by a "TOTAL ... FOR THIS
 * PERIOD" line. A row is: transaction date, posting date, description, then the
 * reference and account numbers and the amount; a credit has a "-" before it.
 * Charges are positive, credits negative, like the other card statements.
 * Every section must add up to its total, and all rows to the change in
 * balance; otherwise the file is refused rather than imported half-way.
 */
export function parseBoaCardPdf(lines: PdfLine[]): ParsedStatement {
  const period = lines.map((l) => l.text.match(/([A-Z][a-z]+ \d{1,2}) - ([A-Z][a-z]+ \d{1,2}), (\d{4})/)).find(Boolean);
  if (!period) throw new UnsupportedFileError(NOT_A_STATEMENT);
  const anyYear = { start: "2000-01-01", end: "2100-01-01" };
  const periodEnd = parseStatementDate(`${period[2]}, ${period[3]}`, anyYear);
  // The start has no year: the one closest to the end (December before a January closing).
  const periodStart = parseStatementDate(period[1], { start: periodEnd, end: periodEnd });
  const window = { start: periodStart, end: periodEnd };
  const previous = summary(lines, /^Previous Balance /);
  const newBalance = summary(lines, /^New Balance Total /);

  const txns: ParsedTxn[] = [];
  let all = 0;
  let refX: number | null = null;
  let section = 0;
  for (const l of lines) {
    const ref = l.parts.find((p) => p.s === "Reference");
    if (ref) {
      refX = ref.x;
      continue;
    }
    if (refX === null) continue;
    const parts = l.parts;
    const amount = lastAmount(l);
    if (/^TOTAL .* FOR THIS PERIOD$/.test(parts.slice(0, -1).filter((p) => p.s !== "-").map((p) => p.s).join(" "))) {
      if (!MONEY.test(amount)) throw new UnsupportedFileError(DOESNT_ADD_UP);
      if (signed(l, amount) !== section) throw new UnsupportedFileError(DOESNT_ADD_UP);
      section = 0;
      continue;
    }
    if (parts.length < 4 || !DAY.test(parts[0].s) || !DAY.test(parts[1].s) || !MONEY.test(amount)) continue;
    const cents = signed(l, amount, refX - 2);
    section += cents;
    all += cents;
    if (cents === 0) continue; // e.g. "INTEREST CHARGED ON PURCHASES 0.00"
    txns.push({
      txnDate: parseStatementDate(parts[0].s, window),
      amountCents: cents,
      rawDesc: parts.slice(2).filter((p) => p.x < refX! - 2).map((p) => p.s).join(" "),
      page: l.page,
      line: l.line,
      ordinal: txns.length,
    });
  }
  // A quiet month may print no transactions table at all; then the balance must not have moved.
  if (refX === null && previous !== newBalance) throw new UnsupportedFileError(NOT_A_STATEMENT);
  if (section !== 0 || previous + all !== newBalance) throw new UnsupportedFileError(DOESNT_ADD_UP);
  return { account: { source: "boa_card", last4: lastFour(lines), kind: "credit_card" }, periodStart, periodEnd, txns };
}
