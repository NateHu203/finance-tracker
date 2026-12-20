import { buildPreview, type ExistingTxn } from "./dedupe";
import { descriptionKey } from "./merchant";
import { BUILTIN_RULES } from "./builtinRules";
import type { ParsedStatement, ParsedTxn, Rule } from "./types";

const rules: Rule[] = BUILTIN_RULES.map((b, i) => ({
  id: i + 1, pattern: b.pattern, categoryId: null, categoryName: b.category ?? null, exclude: !!b.exclude, source: "builtin",
}));

let ord = 0;
const t = (txnDate: string, amountCents: number, rawDesc: string): ParsedTxn => ({
  txnDate, amountCents, rawDesc, page: 1, line: ord + 1, ordinal: ord++,
});
const ROBINHOOD = { source: "robinhood_card", last4: null, kind: "credit_card" } as const;
const card = (txns: ParsedTxn[]): ParsedStatement => ({
  account: ROBINHOOD, periodStart: "2026-11-01", periodEnd: "2026-11-30", txns,
});
let nextId = 100;
const existingFrom = (txns: ParsedTxn[], accountId = 1): ExistingTxn[] =>
  txns.map((x) => ({ id: nextId++, accountId, txnDate: x.txnDate, amountCents: x.amountCents, descKey: descriptionKey(x.rawDesc), rawDesc: x.rawDesc }));

/** Account 1 takes the card statements, 2 the checking ones, as in a fresh database. */
const preview = (parsed: ParsedStatement, existing: ExistingTxn[] = [], existingShas = new Set<string>(), sha256 = "s1") =>
  buildPreview({ parsed, account: { id: parsed.account.kind === "credit_card" ? 1 : 2, kind: parsed.account.kind }, sha256, existingShas, existing, rules });

describe("buildPreview", () => {
  it("the same charge dated a day apart in the CSV and the PDF is a duplicate", () => {
    const csv = existingFrom([t("2026-11-04", 1724, "TST* PHIN COFFEE HOUSE - 857-275-5895 MA")]);
    const p = preview(card([t("2026-11-05", 1724, "TST* PHIN COFFEE HOUSE - 857-275-5895 MA")]), csv);
    expect(p.duplicates).toHaveLength(1);
    expect(p.newTxns).toHaveLength(0);
  });

  it("text that differs only in spacing is the same charge", () => {
    const csv = existingFrom([t("2026-11-09", 5429, "SQ *NORINORI TEST KITCHENBrookline MA"), t("2026-11-25", 2784, "Laderach USA Inc LaderachBoston MA")]);
    const p = preview(card([t("2026-11-09", 5429, "SQ *NORINORI TEST KITCHEN Brookline MA"), t("2026-11-26", 2784, "Laderach USA Inc Laderach Boston MA")]), csv);
    expect(p.duplicates).toHaveLength(2);
    expect(p.uncertain).toHaveLength(0);
  });

  it("a daily coffee at the same price pairs each charge with its nearest twin, once", () => {
    const coffee = "TST* PHIN COFFEE HOUSE - 857-275-5895 MA";
    const csv = existingFrom([t("2026-11-06", 1953, coffee), t("2026-11-11", 1953, coffee), t("2026-11-13", 1953, coffee)]);
    const p = preview(card([t("2026-11-07", 1953, coffee), t("2026-11-12", 1953, coffee), t("2026-11-14", 1953, coffee), t("2026-11-15", 1953, coffee)]), csv);
    expect(p.duplicates.map((d) => d.parsed.txnDate)).toEqual(["2026-11-07", "2026-11-12", "2026-11-14"]);
    expect(p.newTxns.map((n) => n.txnDate)).toEqual(["2026-11-15"]);
  });

  it("a charge just after last month's statement ended is new, even next to the same charge in it", () => {
    const coffee = "TST* PHIN COFFEE HOUSE - 857-275-5895 MA";
    const october = existingFrom([t("2026-10-30", 450, coffee)]).map((e) => ({ ...e, coverage: [["2026-10-01", "2026-10-31"] as [string, string]] }));
    const p = preview(card([t("2026-11-01", 450, coffee)]), october);
    expect(p.duplicates).toHaveLength(0);
    expect(p.newTxns).toHaveLength(1);
  });

  it("a CSV row dated just before the PDF's cycle still pairs, since the PDF row falls inside the CSV's period", () => {
    const coffee = "TST* PHIN COFFEE HOUSE - 857-275-5895 MA";
    const csv = existingFrom([t("2026-11-04", 1724, coffee)]).map((e) => ({ ...e, coverage: [["2026-11-02", "2026-11-28"] as [string, string]] }));
    const pdf = { ...card([t("2026-11-05", 1724, coffee)]), periodStart: "2026-11-05", periodEnd: "2026-12-04" };
    expect(preview(pdf, csv).duplicates).toHaveLength(1);
  });

  it("the same price at the same place more than three days apart is a new charge", () => {
    const coffee = "TST* PHIN COFFEE HOUSE - 857-275-5895 MA";
    const p = preview(card([t("2026-11-10", 1953, coffee)]), existingFrom([t("2026-11-06", 1953, coffee)]));
    expect(p.newTxns).toHaveLength(1);
  });

  beforeEach(() => { ord = 0; });

  it("same sha256 means the whole file was already imported", () => {
    const p = preview(card([t("2026-11-02", 650, "BLUE BOTTLE #42")]), [], new Set(["s1"]));
    expect(p.alreadyImported).toBe(true);
    expect(p.newTxns).toHaveLength(0);
    expect(p.duplicates).toHaveLength(0);
  });

  it("an overlapping file only adds the rows that are not there yet", () => {
    const rows = [
      t("2026-11-02", 650, "BLUE BOTTLE #42"),
      t("2026-11-03", 2400, "UBER *TRIP"),
      t("2026-11-04", 3100, "TRADER JOE'S #552"),
      t("2026-11-05", 1299, "SPOTIFY USA"),
      t("2026-11-06", 8900, "AMZN Mktp US*2K4"),
    ];
    const p = preview(card(rows), existingFrom(rows.slice(0, 3)), new Set(), "s2");
    expect(p.newTxns).toHaveLength(2);
    expect(p.duplicates).toHaveLength(3);
  });

  it("CSV then PDF of the same month: every row is a duplicate", () => {
    const csv = [t("2026-11-02", 650, "BLUE BOTTLE 42"), t("2026-11-03", 2400, "Uber Trip")];
    const pdf = [t("2026-11-02", 650, "BLUE BOTTLE #42 OAKLAND CA"), t("2026-11-03", 2400, "UBER *TRIP")];
    const p = preview(card(pdf), existingFrom(csv), new Set(), "pdf-sha");
    expect(p.newTxns).toHaveLength(0);
    expect(p.duplicates).toHaveLength(2);
  });

  it("two identical coffees on one day stay two", () => {
    const a = t("2026-11-02", 650, "BLUE BOTTLE #42");
    const b = t("2026-11-02", 650, "BLUE BOTTLE #42");
    const p = preview(card([a, b]), existingFrom([a]));
    expect(p.duplicates).toHaveLength(1);
    expect(p.duplicates[0].parsed.ordinal).toBe(a.ordinal);
    expect(p.newTxns).toHaveLength(1);
  });

  it("a different store number of the same merchant is still a duplicate", () => {
    const p = preview(card([t("2026-11-02", 650, "BLUE BOTTLE #42")]), existingFrom([t("2026-11-02", 650, "BLUE BOTTLE #17")]));
    expect(p.duplicates).toHaveLength(1);
  });

  it("same date and amount but another merchant is uncertain", () => {
    const old = existingFrom([t("2026-11-02", 1450, "SWEETGREEN")]);
    const p = preview(card([t("2026-11-02", 1450, "DOORDASH")]), old);
    expect(p.uncertain).toEqual([{ parsed: expect.objectContaining({ rawDesc: "DOORDASH" }), candidates: [old[0].id] }]);
    expect(p.newTxns).toHaveLength(0);
  });

  it("another account never matches", () => {
    const p = preview(card([t("2026-11-02", 650, "BLUE BOTTLE")]), existingFrom([t("2026-11-02", 650, "BLUE BOTTLE")], 2));
    expect(p.newTxns).toHaveLength(1);
  });

  it("two accounts of the same kind keep their rows apart", () => {
    const other = existingFrom([t("2026-11-02", 650, "BLUE BOTTLE")], 7);
    const p = buildPreview({ parsed: card([t("2026-11-02", 650, "BLUE BOTTLE")]), account: { id: 1, kind: "credit_card" }, sha256: "s", existingShas: new Set(), existing: other, rules });
    expect(p.newTxns).toHaveLength(1);
    expect(p.duplicates).toHaveLength(0);
  });

  it("savings charges with no rule default to Other, like checking", () => {
    const p = buildPreview({ parsed: card([t("2026-11-09", 1500, "SOMEWHERE NEW")]), account: { id: 4, kind: "savings" }, sha256: "s", existingShas: new Set(), existing: [], rules });
    expect(p.newTxns[0]).toMatchObject({ categoryName: "Other", kind: "charge" });
  });

  it("a statement with only a card payment adds nothing to spending", () => {
    const p = preview(card([t("2026-11-20", -120000, "PAYMENT THANK YOU")]));
    expect(p.newTxns.filter((x) => !x.excluded)).toHaveLength(0);
    expect(p.excludedCount).toBe(1);
    expect(p.newMerchants).toEqual([]);
  });

  it("plans categories, kinds and new merchants", () => {
    const p = preview(card([
      t("2026-11-02", 650, "BLUE BOTTLE #42"),
      t("2026-11-03", 1800, "SQ *HAPPY LEMON"),
      t("2026-11-04", 900, "SQ *HAPPY LEMON"),
      t("2026-11-05", -2000, "AMZN Mktp US*RETURN"),
    ]));
    const [coffee, lemon1, , refund] = p.newTxns;
    expect(coffee).toMatchObject({ merchant: "Blue Bottle", kind: "charge", categoryName: "Dining", excluded: false });
    expect(lemon1).toMatchObject({ merchant: "Happy Lemon", categoryName: null });
    expect(refund).toMatchObject({ kind: "refund", categoryName: "Shopping", excluded: false });
    expect(p.newMerchants).toEqual([{ merchant: "Happy Lemon", rawDesc: "SQ *HAPPY LEMON", amountCents: 1800 }]);
  });

  it("checking charges with no rule default to Other; deposits are excluded income", () => {
    const boa: ParsedStatement = {
      account: { source: "boa_deposit", last4: null, kind: "checking" }, periodStart: "2026-11-01", periodEnd: "2026-11-30",
      txns: [t("2026-11-09", 15000, "Zelle payment to ALEX R"), t("2026-11-03", -250000, "ACME PAYROLL")],
    };
    const p = preview(boa);
    expect(p.newTxns[0]).toMatchObject({ categoryName: "Other", kind: "charge" });
    expect(p.newTxns[1]).toMatchObject({ kind: "income", excluded: true, categoryName: null });
    expect(p.excludedCount).toBe(1);
  });
});
