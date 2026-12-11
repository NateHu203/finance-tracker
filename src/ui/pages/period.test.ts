import { period } from "./Statements";

const row = (periodStart: string, periodEnd: string) => ({ periodStart, periodEnd }) as Parameters<typeof period>[0];

test("a range inside one month is written closed up, like Dec 1–9", () => {
  expect(period(row("2026-12-01", "2026-12-09"), "2026-12-10")).toBe("Dec 1–9 (so far)");
  expect(period(row("2026-11-03", "2026-11-25"), "2026-12-10")).toBe("Nov 3–25");
});

test("a range across months keeps the spaced dash", () => {
  expect(period(row("2026-11-28", "2026-12-03"), "2026-12-10")).toBe("Nov 28 – Dec 3 (so far)");
});
