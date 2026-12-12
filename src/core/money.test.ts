import { parseAmount, formatCents } from "./money";

describe("parseAmount", () => {
  it.each([
    ["$1,234.56", 123456],
    ["(12.00)", -1200],
    ["12.00 CR", -1200],
    ["-12.00", -1200],
    ["-$12.00", -1200],
    ["$0.99", 99],
    ["7", 700],
    [" 1,000.10 ", 100010],
  ])("%s → %i", (s, want) => {
    expect(parseAmount(s)).toBe(want);
  });

  it("rejects text that is not an amount", () => {
    expect(() => parseAmount("abc")).toThrow();
    expect(() => parseAmount("")).toThrow();
  });
});

describe("formatCents", () => {
  it("formats with dollar sign and thousands", () => {
    expect(formatCents(123456)).toBe("$1,234.56");
    expect(formatCents(-1200)).toBe("-$12.00");
    expect(formatCents(0)).toBe("$0.00");
  });
});
