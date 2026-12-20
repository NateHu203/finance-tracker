import path from "node:path";
import { GlobalWorkerOptions } from "pdfjs-dist/legacy/build/pdf.mjs";
import { freshDb, importFile } from "@/test/importHelper";
import { makePdf, type PdfText } from "@/test/makePdf";
import { detectAndParse } from "./detect";

// In tests pdf.js runs in Node, so its worker is loaded from the file on disk.
GlobalWorkerOptions.workerSrc = path.join(__dirname, "../../../node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs");

/** A row as the statement prints it: dates, description parts, then reference and account numbers (none on interest rows). */
type Row = { date: string; desc: string[]; amount: string; credit?: boolean; refs?: boolean };

/**
 * A made-up BoA credit card statement laid out like the real one: the account
 * summary on page 1, the transactions on page 2 in sections that each end in a
 * "TOTAL ... FOR THIS PERIOD" line. All names and numbers are invented.
 */
function card(opts: {
  period?: string;
  previous?: string;
  newBalance?: string;
  payments?: Row[];
  purchases?: Row[];
  interest?: Row[];
  purchaseTotal?: string;
} = {}) {
  const payments = opts.payments ?? [{ date: "10/20", desc: ["PAYMENT FROM CHK 1234 CONF#abc123xyz"], amount: "50.00", credit: true }];
  const purchases = opts.purchases ?? [
    { date: "10/15", desc: ["STREAMCO *Monthly", "help.example#CA"], amount: "19.99" },
    { date: "11/02", desc: ["RIDECO", "*PLUS", "RIDECO.CA"], amount: "9.99" },
  ];
  const interest = opts.interest ?? [
    { date: "11/11", desc: ["INTEREST CHARGED ON PURCHASES"], amount: "0.00", refs: false },
    { date: "11/11", desc: ["INTEREST CHARGED ON BANK CASH ADVANCES"], amount: "0.00", refs: false },
  ];
  const cents = (rows: Row[]) => rows.reduce((a, r) => a + Math.round(Number(r.amount.replace(/,/g, "")) * 100), 0);
  const money = (c: number) => (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2 });
  const page1: PdfText[] = [
    [450, 700, "Visa Signature®"],
    [450, 688, "Account# 0000 1111 2222 3333"],
    [450, 676, opts.period ?? "October 12 - November 11, 2026"],
    [36, 640, "Account Summary/Payment Information"],
    [36, 620, "Previous Balance"], [261, 620, "$"], [266, 620, opts.previous ?? "40.00"],
    [36, 608, "Payments and Other Credits"], [252, 608, "-$"], [262, 608, money(cents(payments))],
    [36, 596, "Purchases and Adjustments"], [251, 596, "$"], [257, 596, money(cents(purchases))],
    [36, 584, "Fees Charged"], [251, 584, "$"], [257, 584, "0.00"],
    [36, 572, "Interest Charged"], [251, 572, "$"], [257, 572, money(cents(interest))],
    [36, 560, "New Balance Total"], [256, 560, "$"], [261, 560, opts.newBalance ?? "19.98"],
    [36, 520, "Statement Closing Date"], [241, 520, "11/11/2026"],
    [36, 400, "Mail payment to: Bank of America"],
  ];
  const page2: PdfText[] = [
    [36, 760, "ALEX SAMPLE"], [130, 760, "Account # 0000 1111 2222 3333"],
    [36, 740, "Transactions"],
    [36, 728, "Transaction"], [82, 728, "Posting"], [358, 728, "Reference"], [417, 728, "Account"],
    [36, 716, "Date"], [82, 716, "Date"], [117, 716, "Description"], [358, 716, "Number"], [417, 716, "Number"], [497, 716, "Amount"], [559, 716, "Total"],
  ];
  let y = 700;
  const section = (title: string, rows: Row[], totalLabel: string, total: string, credit = false) => {
    page2.push([117, y, title]);
    for (const r of rows) {
      y -= 14;
      page2.push([36, y, r.date], [82, y, r.date]);
      r.desc.forEach((d, i) => page2.push([117 + i * 90, y, d]));
      if (r.refs !== false) page2.push([365, y, "8411"], [423, y, "3333"]);
      if (r.credit) page2.push([499, y, "-"]);
      page2.push([504, y, r.amount]);
    }
    y -= 14;
    page2.push([132, y, totalLabel]);
    if (credit) page2.push([546, y, "-"]);
    page2.push([551, y, total]);
    y -= 20;
  };
  section("Payments and Other Credits", payments, "TOTAL PAYMENTS AND OTHER CREDITS FOR THIS PERIOD", `$${money(cents(payments))}`, true);
  section("Purchases and Adjustments", purchases, "TOTAL PURCHASES AND ADJUSTMENTS FOR THIS PERIOD", opts.purchaseTotal ?? `$${money(cents(purchases))}`);
  section("Interest Charged", interest, "TOTAL INTEREST CHARGED FOR THIS PERIOD", `$${money(cents(interest))}`);
  page2.push([504, 9, "Page 2 of 2"]);
  return makePdf([page1, page2]);
}

describe("BoA credit card PDF statement", () => {
  it("reads a statement with no transactions as an empty period", async () => {
    const st = await detectAndParse("s.pdf", card({ payments: [], purchases: [], interest: [], previous: "40.00", newBalance: "40.00" }));
    expect(st.txns).toEqual([]);
    expect(st.periodEnd).toBe("2026-11-11");
  });

  it("is recognised as the BoA credit card, with the period printed on the statement", async () => {
    const st = await detectAndParse("eStmt_2026-11-11.pdf", card());
    expect(st.account).toEqual({ source: "boa_card", last4: "3333", kind: "credit_card" });
    expect(st.periodStart).toBe("2026-10-12");
    expect(st.periodEnd).toBe("2026-11-11");
  });

  it("reads each row by its transaction date, payments as money in, and skips interest of 0.00", async () => {
    const st = await detectAndParse("s.pdf", card());
    expect(st.txns.map((t) => [t.txnDate, t.amountCents, t.rawDesc])).toEqual([
      ["2026-10-20", -5000, "PAYMENT FROM CHK 1234 CONF#abc123xyz"],
      ["2026-10-15", 1999, "STREAMCO *Monthly help.example#CA"],
      ["2026-11-02", 999, "RIDECO *PLUS RIDECO.CA"],
    ]);
    expect(st.txns.every((t) => t.page === 2 && typeof t.line === "number")).toBe(true);
  });

  it("keeps interest that was actually charged", async () => {
    const interest: Row[] = [{ date: "11/11", desc: ["INTEREST CHARGED ON PURCHASES"], amount: "1.25", refs: false }];
    const st = await detectAndParse("s.pdf", card({ interest, newBalance: "21.23" }));
    expect(st.txns.at(-1)).toMatchObject({ amountCents: 125, rawDesc: "INTEREST CHARGED ON PURCHASES" });
  });

  it("puts a statement that runs from December into January in the right years", async () => {
    const purchases: Row[] = [
      { date: "12/20", desc: ["STREAMCO *Monthly", "help.example#CA"], amount: "19.99" },
      { date: "01/05", desc: ["RIDECO", "*PLUS", "RIDECO.CA"], amount: "9.99" },
    ];
    const st = await detectAndParse("s.pdf", card({ period: "December 12 - January 11, 2027", purchases }));
    expect(st.periodStart).toBe("2026-12-12");
    expect(st.periodEnd).toBe("2027-01-11");
    expect(st.txns.slice(1).map((t) => t.txnDate)).toEqual(["2026-12-20", "2027-01-05"]);
  });

  it("doesn't take a dash in a description for a credit", async () => {
    const purchases: Row[] = [
      { date: "10/15", desc: ["NOODLE BAR", "-", "SPRINGFIELD MA"], amount: "19.99" },
      { date: "11/02", desc: ["RIDECO", "*PLUS", "RIDECO.CA"], amount: "9.99" },
    ];
    const st = await detectAndParse("s.pdf", card({ purchases }));
    expect(st.txns[1]).toMatchObject({ amountCents: 1999, rawDesc: "NOODLE BAR - SPRINGFIELD MA" });
  });

  it("refuses a statement whose rows don't add up to a section's total", async () => {
    await expect(detectAndParse("s.pdf", card({ purchaseTotal: "$29.99" }))).rejects.toThrow(/add up/i);
  });

  it("refuses a statement whose rows don't add up to the change in balance", async () => {
    await expect(detectAndParse("s.pdf", card({ newBalance: "25.00" }))).rejects.toThrow(/add up/i);
  });

  it("leaves the payment from checking out of spending and counts the purchases", async () => {
    const db = await freshDb();
    await importFile(db, "s.pdf", await detectAndParse("s.pdf", card()));
    const rows = await db.all<{ excluded: number; account: string }>(
      "SELECT t.excluded, a.name account FROM txns t JOIN accounts a ON a.id = t.account_id ORDER BY t.id",
    );
    expect(rows).toEqual([
      { excluded: 1, account: "BoA Credit Card" },
      { excluded: 0, account: "BoA Credit Card" },
      { excluded: 0, account: "BoA Credit Card" },
    ]);
  });
});
