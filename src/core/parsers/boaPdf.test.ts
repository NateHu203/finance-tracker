import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { GlobalWorkerOptions } from "pdfjs-dist/legacy/build/pdf.mjs";
import { freshDb, importFile } from "@/test/importHelper";
import { makePdf, type PdfText } from "@/test/makePdf";
import { detectAndParse } from "./detect";

// In tests pdf.js runs in Node, so its worker is loaded from the file on disk.
GlobalWorkerOptions.workerSrc = path.join(__dirname, "../../../node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs");

type Txn = [date: string, desc: string, amount: string, wrapped?: string];

/** A made-up BoA checking statement laid out like the real one: summary on page 1, the two tables on page 2. */
function statement(opts: { breakAfter?: number; begin?: string; end?: string; deposits?: Txn[]; withdrawals?: Txn[]; depositTotal?: string; withdrawalTotal?: string } = {}) {
  const deposits = opts.deposits ?? [["11/04/26", "Zelle payment from SAM DOE Conf# abc123", "500.00"]];
  const withdrawals = opts.withdrawals ?? [
    ["10/29/26", "PURCHASE 1028 APPLE.COM/BILL 866-712-7753 CA", "-9.99"],
    ["11/02/26", "Robinhood Card DES:Payment ID: INDN:ALEX SAMPLE CO ID:1000000001 PPD", "-200.00"],
    ["11/03/26", "ROBINHOOD DES:DEBITS ID:XXXXXXXXX INDN:Alex Sample CO ID:2000000002", "-40.00", "WEB"],
    ["11/10/26", "COMCAST-XFINITY DES:CABLE SVCS ID:1 INDN:Alex *Sample CO ID:3000000003", "-15.45", "PPD"],
  ];
  const page1: PdfText[] = [
    [400, 700, "Bank of America, N.A."],
    [36, 470, "Your Adv Plus Banking"],
    [36, 434, "for October 27, 2026 to November 23, 2026"],
    [378, 434, "Account number: 0000 1111 2222"],
    [36, 390, "Account summary"],
    [36, 373, "Beginning balance on October 27, 2026"], [300, 373, opts.begin ?? "$1,000.00"],
    [36, 280, "Ending balance on November 23, 2026"], [293, 280, opts.end ?? "$1,234.56"],
    [504, 11, "Page 1 of 2"],
  ];
  let page2: PdfText[] = [[36, 760, "ALEX SAMPLE"], [99, 760, "Account # 0000 1111 2222"]];
  const extra: PdfText[][] = [];
  let y = 660;
  const table = (title: string, rows: Txn[], totalLabel: string, total: string) => {
    page2.push([36, y, title]);
    y -= 12;
    page2.push([36, y, "Date"], [91, y, "Description"], [550, y, "Amount"]);
    rows.forEach(([date, desc, amount, wrapped], i) => {
      if (title.startsWith("Withdrawals") && i === opts.breakAfter) {
        // The table runs onto a new page, under a "continued" heading and the column header again.
        page2.push([504, 9, "Page 2 of 3"]);
        extra.push(page2);
        page2 = [[36, 760, "ALEX SAMPLE"], [99, 760, "Account # 0000 1111 2222"], [36, 700, `${title} - continued`]];
        y = 688;
        page2.push([36, y, "Date"], [91, y, "Description"], [550, y, "Amount"]);
      }
      y -= 18;
      page2.push([36, y, date], [91, y, desc], [540, y, amount]);
      if (wrapped) {
        y -= 11;
        page2.push([91, y, wrapped]);
      }
    });
    y -= 20;
    page2.push([36, y, totalLabel], [525, y, total]);
    y -= 40;
  };
  table("Deposits and other additions", deposits, "Total deposits and other additions", opts.depositTotal ?? "$500.00");
  table("Withdrawals and other subtractions", withdrawals, "Total withdrawals and other subtractions", opts.withdrawalTotal ?? "-$265.44");
  page2.push([504, 9, "Page 2 of 2"]);
  return makePdf([page1, ...extra, page2]);
}

/** A made-up BoA savings statement with no activity: summary only, no tables. */
function savings(product = "Your Bank of America Advantage Savings", promo = "You have the power to pursue your savings goals with education.") {
  const page1: PdfText[] = [
    [400, 700, "Bank of America, N.A."],
    [36, 470, product],
    [36, 434, "for October 17, 2026 to November 13, 2026"],
    [378, 434, "Account number: 0000 3333 4444"],
    [36, 400, promo],
    [36, 390, "Account summary"],
    [36, 373, "Beginning balance on October 17, 2026"], [300, 373, "$100.00"],
    [36, 280, "Ending balance on November 13, 2026"], [300, 280, "$100.00"],
    [504, 11, "Page 1 of 2"],
  ];
  const page2: PdfText[] = [[36, 760, "ALEX SAMPLE"], [99, 760, "Account # 0000 3333 4444"], [504, 9, "Page 2 of 2"]];
  return makePdf([page1, page2]);
}

const fixtures = path.join(__dirname, "../../../tests/fixtures");

describe("BoA checking PDF statement", () => {
  it("is recognised as a BoA checking account with its last 4 digits, and the period printed on the statement", async () => {
    const st = await detectAndParse("eStmt_2026-11-23.pdf", statement());
    expect(st.account).toEqual({ source: "boa_deposit", last4: "2222", kind: "checking" });
    expect(st.periodStart).toBe("2026-10-27");
    expect(st.periodEnd).toBe("2026-11-23");
    expect(st.txns).toHaveLength(5);
  });

  it("counts money out as positive and money in as negative, like the BoA CSV", async () => {
    const st = await detectAndParse("s.pdf", statement());
    expect(st.txns.map((t) => [t.txnDate, t.amountCents])).toEqual([
      ["2026-11-04", -50000],
      ["2026-10-29", 999],
      ["2026-11-02", 20000],
      ["2026-11-03", 4000],
      ["2026-11-10", 1545],
    ]);
  });

  it("joins a description that wraps onto a second line, and records where each row is", async () => {
    const st = await detectAndParse("s.pdf", statement());
    expect(st.txns[3].rawDesc).toBe("ROBINHOOD DES:DEBITS ID:XXXXXXXXX INDN:Alex Sample CO ID:2000000002 WEB");
    expect(st.txns[4].rawDesc).toMatch(/ PPD$/);
    expect(st.txns.every((t) => t.page === 2 && typeof t.line === "number")).toBe(true);
    expect(st.txns[1].line).toBeLessThan(st.txns[2].line!);
  });

  it("reads a table that continues onto the next page", async () => {
    const st = await detectAndParse("s.pdf", statement({ breakAfter: 2 }));
    expect(st.txns).toHaveLength(5);
    expect(st.txns.map((t) => t.page)).toEqual([2, 2, 2, 3, 3]);
  });

  it("refuses a statement whose rows don't add up to a table's total", async () => {
    await expect(detectAndParse("s.pdf", statement({ withdrawalTotal: "-$265.45" }))).rejects.toThrow(/add up/i);
  });

  it("refuses a statement whose rows don't add up to the change in balance (e.g. a table it can't read)", async () => {
    await expect(detectAndParse("s.pdf", statement({ end: "$1,200.00" }))).rejects.toThrow(/add up/i);
  });

  it("reads a statement with no transactions as an empty period", async () => {
    const st = await detectAndParse("s.pdf", statement({ deposits: [], withdrawals: [], depositTotal: "$0.00", withdrawalTotal: "-$0.00", end: "$1,000.00" }));
    expect(st.txns).toEqual([]);
    expect([st.periodStart, st.periodEnd]).toEqual(["2026-10-27", "2026-11-23"]);
  });

  it("reads a savings statement as savings, even with no transaction tables", async () => {
    const st = await detectAndParse("s.pdf", savings());
    expect(st.account).toEqual({ source: "boa_deposit", last4: "4444", kind: "savings" });
    expect(st.txns).toEqual([]);
    expect([st.periodStart, st.periodEnd]).toEqual(["2026-10-17", "2026-11-13"]);
  });

  it("a checking statement that mentions savings in a promo line stays checking", async () => {
    const st = await detectAndParse("s.pdf", savings("Your Adv Plus Banking", "Your savings goals start with a plan."));
    expect(st.account.kind).toBe("checking");
  });

  it("leaves card payments, brokerage transfers and money received out of spending", async () => {
    const db = await freshDb();
    await importFile(db, "s.pdf", await detectAndParse("s.pdf", statement()));
    const rows = await db.all<{ raw_desc: string; excluded: number }>("SELECT raw_desc, excluded FROM txns ORDER BY id");
    expect(rows.map((r) => r.excluded)).toEqual([1, 0, 1, 1, 0]);
  });

  it("still refuses a PDF that isn't a statement", async () => {
    await expect(detectAndParse("x.pdf", makePdf([[[72, 700, "Hello"]]]))).rejects.toThrow("This isn't a Robinhood or BoA statement.");
  });

  // The user's real statement is kept out of git; this only runs where it exists.
  it.runIf(existsSync(path.join(fixtures, "boa-sample.pdf")))("reads the real sample statement", async () => {
    const st = await detectAndParse("eStmt.pdf", new Uint8Array(readFileSync(path.join(fixtures, "boa-sample.pdf"))));
    expect(st.account.source).toBe("boa_deposit");
    expect(st.txns.length).toBeGreaterThan(5);
  });
});
