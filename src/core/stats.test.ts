import { categoryHistory, categoryTotals, dailyTotals, monthIncome, paceSeries, pickOverviewMonth, type Spend } from "./stats";

const s = (txnDate: string, amountCents: number, categoryId: number | null = 1, excluded = false): Spend[number] => ({
  txnDate, amountCents, categoryId, excluded,
});
const DINING = 1, SHOPPING = 2;

const nov = [s("2026-11-02", 1000), s("2026-11-05", 2000, SHOPPING), s("2026-11-10", 500), s("2026-11-28", 4000)];
const dec = [s("2026-12-01", 700), s("2026-12-04", 3000, SHOPPING), s("2026-12-10", 1300)];

describe("pickOverviewMonth", () => {
  it("opens the latest month with data, as of its last transaction", () => {
    expect(pickOverviewMonth([...nov, ...dec], "2026-12-11")).toEqual({
      month: "2026-12", asOf: "2026-12-10", isComplete: false, hasPrevious: true,
    });
  });

  it("a month that has ended is complete and runs to its last day", () => {
    expect(pickOverviewMonth(nov, "2026-12-11")).toEqual({ month: "2026-11", asOf: "2026-11-30", isComplete: true, hasPrevious: false });
  });

  it("can open a chosen month", () => {
    expect(pickOverviewMonth([...nov, ...dec], "2026-12-11", "2026-11")!.month).toBe("2026-11");
  });

  it("ignores excluded rows when deciding which months have data", () => {
    const r = pickOverviewMonth([...nov, s("2026-12-03", -50000, null, true)], "2026-12-11");
    expect(r!.month).toBe("2026-11");
  });

  it("returns null with no data", () => {
    expect(pickOverviewMonth([], "2026-12-11")).toBeNull();
  });
});

describe("paceSeries", () => {
  it("cumulates this month through asOf and the whole previous month", () => {
    const p = paceSeries([...nov, ...dec], "2026-12", "2026-12-10");
    expect(p.current).toHaveLength(10);
    expect(p.current[0]).toBe(700);
    expect(p.current[3]).toBe(3700);
    expect(p.current[9]).toBe(5000);
    expect(p.previous).toHaveLength(30);
    expect(p.previous![9]).toBe(3500);
    expect(p.previous![29]).toBe(7500);
  });

  it("previous is null with only one month of data", () => {
    expect(paceSeries(dec, "2026-12", "2026-12-10").previous).toBeNull();
  });

  it("refunds lower the total and excluded rows never count", () => {
    const rows = [s("2026-12-01", 5000, SHOPPING), s("2026-12-02", -2000, SHOPPING), s("2026-12-03", 120000, null, true)];
    expect(paceSeries(rows, "2026-12", "2026-12-03").current).toEqual([5000, 3000, 3000]);
  });
});

describe("dailyTotals", () => {
  it("has one slot per day with nulls after asOf", () => {
    const d = dailyTotals(dec, "2026-12", "2026-12-10");
    expect(d).toHaveLength(31);
    expect(d[0]).toBe(700);
    expect(d[1]).toBe(0);
    expect(d[10]).toBeNull();
  });
  it("February has 28 days", () => {
    expect(dailyTotals([s("2027-02-03", 100)], "2027-02", "2027-02-28")).toHaveLength(28);
  });
});

describe("categoryTotals", () => {
  it("sorts by amount and compares with the same days last month", () => {
    expect(categoryTotals([...nov, ...dec], "2026-12", "2026-12-10")).toEqual([
      { categoryId: SHOPPING, cents: 3000, deltaVsPrevSameDay: 1000 },
      { categoryId: DINING, cents: 2000, deltaVsPrevSameDay: 500 },
    ]);
  });
  it("a $20 refund reduces its category", () => {
    const t = categoryTotals([s("2026-12-01", 5000, SHOPPING), s("2026-12-02", -2000, SHOPPING)], "2026-12", "2026-12-10");
    expect(t[0].cents).toBe(3000);
  });
  it("delta is null without previous-month data", () => {
    expect(categoryTotals(dec, "2026-12", "2026-12-10")[0].deltaVsPrevSameDay).toBeNull();
  });
  it("payments and income never appear", () => {
    const t = categoryTotals([...dec, s("2026-12-05", 120000, null, true), s("2026-12-06", -250000, null, true)], "2026-12", "2026-12-10");
    expect(t.map((x) => x.categoryId)).toEqual([SHOPPING, DINING]);
  });
});

describe("categoryHistory", () => {
  it("returns n months oldest first, zeros where empty", () => {
    expect(categoryHistory([...nov, ...dec], DINING, "2026-12", 3)).toEqual([
      { month: "2026-10", cents: 0 },
      { month: "2026-11", cents: 5500 },
      { month: "2026-12", cents: 2000 },
    ]);
  });
});

describe("monthIncome", () => {
  const inc = (txnDate: string, amountCents: number, kind: "income" | "transfer" = "income"): Spend[number] => ({
    txnDate, amountCents, categoryId: null, excluded: true, kind,
  });
  it("adds up money received in the month, up to the day the overview runs to", () => {
    const rows = [inc("2026-11-04", -260000), inc("2026-11-20", -5000), inc("2026-12-01", -100000), ...nov];
    expect(monthIncome(rows, "2026-11", "2026-11-30")).toBe(265000);
    expect(monthIncome(rows, "2026-11", "2026-11-10")).toBe(260000);
  });
  it("leaves out transfers between your own accounts and card refunds", () => {
    const rows = [inc("2026-11-04", -50000, "transfer"), s("2026-11-05", -1200)];
    expect(monthIncome(rows, "2026-11", "2026-11-30")).toBe(0);
  });
});
