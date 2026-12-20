import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { GlobalWorkerOptions } from "pdfjs-dist/legacy/build/pdf.mjs";
import { freshDb, importFile } from "@/test/importHelper";
import { makePdf, type PdfText } from "@/test/makePdf";
import { detectAndParse } from "./detect";

GlobalWorkerOptions.workerSrc = path.join(__dirname, "../../../node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs");

// [tran date, post date, reference, description pieces, amount]
type Row = [string, string, string, string[], string];

/** A made-up Robinhood Gold statement laid out like the real one: summary and rows on page 1, more rows and interest on page 2. */
function statement(opts: { closing?: string; previous?: string; newBalance?: string; page1?: Row[]; page2?: Row[]; interest?: string } = {}) {
  const page1Rows = opts.page1 ?? [
    ["11/05", "11/06", "2413746N5EJL86FZF", ["TST* PHIN COFFEE HOUSE - 857-275-5895 MA"], "17.24"],
    ["11/06", "11/06", "2420429N8028H38TY", ["UBER", "*EATS HELP.UBER.COM CA"], "24.42"],
    ["11/11", "11/11", "7442057NQ00XST00V", ["PAYMENT - THANK YOU"], "48.00-"],
  ];
  const page2Rows = opts.page2 ?? [
    ["12/01", "12/01", "7403629NZMM8X1SLY", ["UBER", "*EATS", "80059289 CREDIT"], "4.99-"],
    ["12/02", "12/02", "2469216P1BR1DJRFA", ["AMAZON MKTPL*X64356FF3 Amzn.com/bill WA"], "1,021.65"],
  ];
  const page1: PdfText[] = [
    [36, 711, "ALEX SAMPLE"], [381, 711, "Account Number: XXXX XXXX XXXX 0000"],
    [43, 683, "ACCOUNT SUMMARY"], [318, 683, "PAYMENT INFORMATION"],
    [43, 652, "Statement Closing Date"], [225, 652, opts.closing ?? "December 04, 2026"],
    [43, 643, "Days in Billing Cycle"], [285, 643, "29"],
    [43, 634, "Previous Balance"], [266, 634, opts.previous ?? "$100.00"],
    [43, 570, "= New Balance"], [266, 570, opts.newBalance ?? "$1,113.42"],
    [43, 559, "Questions? Contact support via the Robinhood Banking app"],
    [40, 423, "TRANSACTIONS"],
  ];
  const header = (y: number): PdfText[] => [[44, y + 9, "Tran"], [78, y + 9, "Post"], [44, y, "Date"], [78, y, "Date"], [106, y, "Reference Number"], [213, y, "Transaction Description"], [542, y, "Amount"]];
  const rows = (list: Row[], top: number): PdfText[] =>
    list.flatMap(([tran, post, ref, desc, amount], i) => {
      const y = top - i * 10.5;
      return [[40, y, tran], [73, y, post], [106, y, ref], ...desc.map((d, j): PdfText => [213 + j * 28, y, d]), [546, y, amount]];
    });
  page1.push(...header(397), ...rows(page1Rows, 385), [242, 290, "Transactions continued on next page"]);
  const page2: PdfText[] = [
    [40, 726, "TRANSACTIONS (continued)"], ...header(700), ...rows(page2Rows, 689),
    [213, 372, "TOTAL FEES FOR THIS PERIOD"], [551, 372, "0.00"],
    [213, 354, "INTEREST CHARGED"],
    [40, 343, "12/04"], [73, 343, "12/04"], [213, 343, "INTEREST CHARGE ON PURCHASES"], [546, 343, opts.interest ?? "3.10"],
    [40, 333, "12/04"], [73, 333, "12/04"], [213, 333, "Interest Charge on Cash Advances"], [551, 333, "0.00"],
    [213, 322, "TOTAL INTEREST FOR THIS PERIOD"], [546, 322, opts.interest ?? "3.10"],
  ];
  return makePdf([page1, page2]);
}

const fixtures = path.join(__dirname, "../../../tests/fixtures");

describe("Robinhood Gold card PDF statement", () => {
  it("is recognised as Robinhood Gold, covering the billing cycle up to the closing date", async () => {
    const st = await detectAndParse("Credit Statement December 2026.pdf", statement());
    expect(st.account).toEqual({ source: "robinhood_card", last4: null, kind: "credit_card" });
    expect(st.periodStart).toBe("2026-11-05");
    expect(st.periodEnd).toBe("2026-12-04");
  });

  it("reads charges as positive and payments and credits (trailing '-') as negative, by transaction date", async () => {
    const st = await detectAndParse("s.pdf", statement());
    expect(st.txns.map((t) => [t.txnDate, t.amountCents])).toEqual([
      ["2026-11-05", 1724],
      ["2026-11-06", 2442],
      ["2026-11-11", -4800],
      ["2026-12-01", -499],
      ["2026-12-02", 102165],
      ["2026-12-04", 310],
    ]);
  });

  it("keeps the description as printed, without the reference number, and records page and line", async () => {
    const st = await detectAndParse("s.pdf", statement());
    expect(st.txns[1].rawDesc).toBe("UBER *EATS HELP.UBER.COM CA");
    expect(st.txns[3].rawDesc).toBe("UBER *EATS 80059289 CREDIT");
    expect(st.txns[5].rawDesc).toBe("INTEREST CHARGE ON PURCHASES");
    expect(st.txns.map((t) => t.page)).toEqual([1, 1, 1, 2, 2, 2]);
  });

  it("gives December rows of a January statement the previous year", async () => {
    const st = await detectAndParse("s.pdf", statement({
      closing: "January 03, 2027",
      page1: [["12/28", "12/29", "2413746N5EJL86FZF", ["TST* PHIN COFFEE HOUSE - 857-275-5895 MA"], "17.24"]],
      page2: [["01/02", "01/02", "2469216P1BR1DJRFA", ["AMAZON MKTPL*X64356FF3 Amzn.com/bill WA"], "10.00"]],
      newBalance: "$130.34",
    }));
    expect(st.txns[0].txnDate).toBe("2026-12-28");
    expect(st.txns[1].txnDate).toBe("2027-01-02");
  });

  it("refuses a statement whose rows don't add up to the change in balance", async () => {
    await expect(detectAndParse("s.pdf", statement({ newBalance: "$1,113.43" }))).rejects.toThrow(/add up/i);
  });

  it("leaves the card payment out of spending and lets the refund lower it", async () => {
    const db = await freshDb();
    await importFile(db, "s.pdf", await detectAndParse("s.pdf", statement()));
    const rows = await db.all<{ amount_cents: number; kind: string; excluded: number }>("SELECT amount_cents, kind, excluded FROM txns ORDER BY id");
    expect(rows.map((r) => [r.kind, r.excluded])).toEqual([
      ["charge", 0], ["charge", 0], ["payment", 1], ["refund", 0], ["charge", 0], ["charge", 0],
    ]);
  });

  // The user's real statement is kept out of git; this only runs where it exists.
  it.runIf(existsSync(path.join(fixtures, "robinhood-sample.pdf")))("reads the real sample statement", async () => {
    const st = await detectAndParse("s.pdf", new Uint8Array(readFileSync(path.join(fixtures, "robinhood-sample.pdf"))));
    expect(st.account).toEqual({ source: "robinhood_card", last4: null, kind: "credit_card" });
    expect(st.txns.length).toBeGreaterThan(20);
  });
});
