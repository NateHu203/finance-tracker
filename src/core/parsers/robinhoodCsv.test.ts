import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { freshDb, importFile } from "@/test/importHelper";
import { detectAndParse } from "./detect";
import { parseRobinhoodCsv } from "./robinhood";

const fixtures = path.join(__dirname, "../../../tests/fixtures");
const madeUp = readFileSync(path.join(fixtures, "robinhood-made-up.csv"), "utf8");
// The export as of late 2026: Time and Cardholder columns, and dates written 2026-12-04.
const madeUp2026 = readFileSync(path.join(fixtures, "robinhood-made-up-2026.csv"), "utf8");
const bytes = (s: string) => new TextEncoder().encode(s);

describe("Robinhood Gold card CSV", () => {
  it("is recognised by its column names (the file never says Robinhood)", async () => {
    const st = await detectAndParse("9ccca74e.csv", bytes(madeUp));
    expect(st.account).toEqual({ source: "robinhood_card", last4: null, kind: "credit_card" });
  });

  it("reads posted rows only: pending ones get reposted later, and the footer has no dates", () => {
    const st = parseRobinhoodCsv(madeUp);
    expect(st.txns).toHaveLength(7);
    expect(st.periodStart).toBe("2026-11-02");
    expect(st.periodEnd).toBe("2026-11-08");
    expect(st.txns.some((t) => t.rawDesc.includes("Netflix"))).toBe(false);
  });

  it("works out a blank amount from the running balance", () => {
    const st = parseRobinhoodCsv(madeUp);
    expect(st.txns.find((t) => t.rawDesc.startsWith("TARGET"))!.amountCents).toBe(4500);
    expect(st.txns.find((t) => t.rawDesc.startsWith("LYFT"))!.amountCents).toBe(1475);
  });

  it("keeps money out positive and credits negative, so the totals add up", () => {
    const st = parseRobinhoodCsv(madeUp);
    const charges = st.txns.filter((t) => t.amountCents > 0).reduce((a, t) => a + t.amountCents, 0);
    const credits = st.txns.filter((t) => t.amountCents < 0).reduce((a, t) => a + t.amountCents, 0);
    expect(charges).toBe(9275);
    expect(credits).toBe(-51200);
  });

  it("records the CSV line, uses the statement text, and falls back to the merchant name when it's empty", () => {
    const st = parseRobinhoodCsv(madeUp);
    expect(st.txns[0]).toMatchObject({ txnDate: "2026-11-08", page: null, line: 4, ordinal: 0, rawDesc: "UBER *EATS HELP.UBER.COMCA" });
    expect(st.txns.find((t) => t.line === 9)!.rawDesc).toBe("Blue Bottle");
  });

  it("refuses the file when a balance disagrees with an amount, rather than guess", () => {
    const broken = madeUp.replace("2026/11/6,-12,0,77.35", "2026/11/6,-12,0,78.35");
    expect(() => parseRobinhoodCsv(broken)).toThrow(/balance/i);
  });

  it("refuses the file when the oldest row has no amount, since nothing older gives its balance", () => {
    const broken = madeUp.replace("2026/11/2,-500,0,20", "2026/11/2,,0,20");
    expect(() => parseRobinhoodCsv(broken)).toThrow(/line 10/i);
  });

  it("a card payment written 'PAYMENT - THANK YOU' is excluded, not counted as a refund", async () => {
    const db = await freshDb();
    await importFile(db, "rh.csv", parseRobinhoodCsv(madeUp));
    const [row] = await db.all<{ excluded: number; kind: string }>("SELECT excluded, kind FROM txns WHERE raw_desc = 'PAYMENT - THANK YOU'");
    expect(row).toEqual({ excluded: 1, kind: "payment" });
  });

  it("takes the merchant name from Robinhood's Merchant column", async () => {
    const st = parseRobinhoodCsv(madeUp);
    expect(st.txns[0].merchant).toBe("Uber Eats");
    const db = await freshDb();
    await importFile(db, "rh.csv", st);
    const names = (await db.all<{ merchant: string }>("SELECT DISTINCT merchant FROM txns")).map((r) => r.merchant);
    expect(names).toContain("Interest Charge");
    expect(names).toContain("Blue Bottle");
  });

  it("tidies an all-caps merchant name but keeps short brand initials", () => {
    const st = parseRobinhoodCsv(madeUp.replace("Posted,Purchase,Target,", "Posted,Purchase,STAR OSCO H&M,"));
    expect(st.txns.find((t) => t.line === 6)!.merchant).toBe("Star Osco H&M");
  });

  it("leaves a mangled merchant name out, so the app falls back to reading the statement text", () => {
    const st = parseRobinhoodCsv(madeUp.replace("Posted,Purchase,Lyft,", "Posted,Purchase,Lyft* Ab12cd,").replace("Posted,Purchase,Target,", "Posted,Purchase,Target__,"));
    expect(st.txns.find((t) => t.line === 8)!.merchant).toBeUndefined();
    expect(st.txns.find((t) => t.line === 6)!.merchant).toBeUndefined();
  });

  const real = path.join(fixtures, "robinhood-sample.csv");
  it.runIf(existsSync(real))("reads the real sample kept on this Mac (never committed)", () => {
    const st = parseRobinhoodCsv(readFileSync(real, "utf8"));
    expect(st.txns.length).toBeGreaterThan(50);
    expect(st.txns.every((t) => t.amountCents !== 0)).toBe(true);
  });

  describe("the newer export with Time and Cardholder columns", () => {
    it("is still recognised as Robinhood", async () => {
      const st = await detectAndParse("917612fc.csv", bytes(madeUp2026));
      expect(st.account).toEqual({ source: "robinhood_card", last4: null, kind: "credit_card" });
    });

    it("reads each value from its named column, not its position, and takes dashed dates", () => {
      const st = parseRobinhoodCsv(madeUp2026);
      expect(st.txns).toHaveLength(4);
      expect(st.periodStart).toBe("2026-12-01");
      expect(st.periodEnd).toBe("2026-12-04");
      const bakery = st.txns.find((t) => t.rawDesc.startsWith("TST*CORNER BAKERY"))!;
      expect(bakery).toMatchObject({ txnDate: "2026-12-04", amountCents: 1400, merchant: "Corner Bakery", line: 3 });
      expect(st.txns.find((t) => t.rawDesc === "PAYMENT - THANK YOU")!.amountCents).toBe(-20000);
    });

    it("still refuses a CSV that's missing one of the columns it needs", async () => {
      const noBalance = madeUp2026.replace("Balance,", "").replace(/,(\d+\.\d\d|),(Posted|Pending)/g, ",$2");
      await expect(detectAndParse("x.csv", bytes(noBalance))).rejects.toThrow("This isn't a Robinhood or BoA statement.");
    });
  });
});
