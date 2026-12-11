import { parseStatementDate } from "./dates";

const decJan = { start: "2026-12-15", end: "2027-01-14" };

describe("parseStatementDate", () => {
  it("infers the year from the statement period across a year boundary", () => {
    expect(parseStatementDate("12/28", decJan)).toBe("2026-12-28");
    expect(parseStatementDate("01/03", decJan)).toBe("2027-01-03");
  });
  it("accepts full dates", () => {
    expect(parseStatementDate("11/03/2026", decJan)).toBe("2026-11-03");
    expect(parseStatementDate("11/03/26", decJan)).toBe("2026-11-03");
    expect(parseStatementDate("2026-11-03", decJan)).toBe("2026-11-03");
  });
  it("accepts month names", () => {
    expect(parseStatementDate("Dec 28", decJan)).toBe("2026-12-28");
    expect(parseStatementDate("Jan 3, 2027", decJan)).toBe("2027-01-03");
  });
  it("rejects nonsense", () => {
    expect(() => parseStatementDate("13/45", decJan)).toThrow();
  });
});
