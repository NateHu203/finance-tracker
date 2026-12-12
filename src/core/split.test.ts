import { applyShare, myShareCents, peopleSummary, personBalance, splitTotals, type SplitRow } from "./split";

describe("myShareCents", () => {
  it("halves, odd cent to me", () => {
    expect(myShareCents(8001, 2)).toBe(4001);
    expect(myShareCents(8000, 2)).toBe(4000);
  });
  it("a split refund gives me the smaller half back", () => expect(myShareCents(-8001, 2)).toBe(-4000));
  it("unsplit is the whole amount", () => expect(myShareCents(1840, 1)).toBe(1840));
});

it("applyShare rewrites amounts only in mine mode", () => {
  const s = [{ txnDate: "2026-12-01", amountCents: 1841, categoryId: 1, excluded: false, kind: "charge" as const, splitWays: 2 }];
  expect(applyShare(s, "mine")[0].amountCents).toBe(921);
  expect(applyShare(s, "full")[0].amountCents).toBe(1841);
});

it("peopleSummary: together, their part, repayments and balance", () => {
  const r = (txnDate: string, amountCents: number, o: Partial<SplitRow> = {}): SplitRow =>
    ({ personId: 1, personName: "Alex R", txnDate, amountCents, splitWays: 2, kind: "charge", excluded: false, excludeReason: null, ...o });
  const rows = [
    r("2026-11-20", 6000), // last month: Alex's part 3000
    r("2026-12-02", 1841), // Alex's part 920
    r("2026-12-03", -1000, { kind: "refund" }), // Alex's part -500
    r("2026-12-04", 9999, { excluded: true }), // ignored
    r("2026-12-05", -2000, { kind: "transfer", splitWays: 1, excluded: true, excludeReason: "Repayment" }),
  ];
  expect(peopleSummary(rows, "2026-12")).toEqual([{
    personId: 1, name: "Alex R", monthCount: 2, togetherCents: 841, theirPartCents: 420,
    theirPartAllCents: 3420, paidBackCents: 2000, owesCents: 1420,
  }]);
});

it("peopleSummary leaves out people with nothing this month and a zero balance", () => {
  const rows: SplitRow[] = [
    { personId: 2, personName: "Sam K", txnDate: "2026-10-01", amountCents: 2000, splitWays: 2, kind: "charge", excluded: false, excludeReason: null },
    { personId: 2, personName: "Sam K", txnDate: "2026-10-09", amountCents: -1000, splitWays: 1, kind: "transfer", excluded: true, excludeReason: "Repayment" },
  ];
  expect(peopleSummary(rows, "2026-12")).toEqual([]);
});

it("applyShare halves only charges and refunds", () => {
  const s = [{ txnDate: "2026-12-01", amountCents: 8000, categoryId: 1, excluded: false, kind: "transfer" as const, splitWays: 2 }];
  expect(applyShare(s, "mine")[0].amountCents).toBe(8000);
});

it("personBalance gives a settled person's all-time totals, not zeros", () => {
  const rows: SplitRow[] = [
    { personId: 2, personName: "Sam K", txnDate: "2026-10-01", amountCents: 2000, splitWays: 2, kind: "charge", excluded: false, excludeReason: null },
    { personId: 2, personName: "Sam K", txnDate: "2026-12-09", amountCents: -1000, splitWays: 1, kind: "transfer", excluded: true, excludeReason: "Repayment" },
  ];
  expect(personBalance(rows, 2)).toMatchObject({ theirPartAllCents: 1000, paidBackCents: 1000, owesCents: 0 });
  expect(personBalance(rows, 9)).toBeNull();
});

describe("splitTotals", () => {
  const r = (amountCents: number, personName: string | null, splitWays = 2, excluded = false) => ({ amountCents, personName, splitWays, excluded });
  it("adds up their part per person, largest first, skipping unsplit and excluded rows", () => {
    expect(splitTotals([r(1840, "Alex R"), r(651, "Sam K"), r(2216, "Alex R"), r(999, null, 1), r(5000, "Alex R", 2, true)])).toEqual([
      { name: "Alex R", theirCents: 920 + 1108, count: 2 },
      { name: "Sam K", theirCents: 325, count: 1 },
    ]);
  });
  it("keeps splits with no one named together", () => {
    expect(splitTotals([r(1000, null), r(400, null)])).toEqual([{ name: null, theirCents: 700, count: 2 }]);
  });
  it("is empty with nothing split", () => expect(splitTotals([r(1000, null, 1)])).toEqual([]));
});
