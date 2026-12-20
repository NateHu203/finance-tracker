import { readFileSync } from "node:fs";
import path from "node:path";
import { parseBoaCsv } from "./boaCsv";

const text = readFileSync(path.join(__dirname, "../../../tests/fixtures/boa-sample.csv"), "utf8");

describe("parseBoaCsv", () => {
  const st = parseBoaCsv(text);

  it("reads the six transactions and skips the balance row", () => {
    expect(st.account).toEqual({ source: "boa_deposit", last4: null, kind: "checking" });
    expect(st.txns).toHaveLength(6);
  });

  it("an export with no rows is still refused: it has no period to record", () => {
    expect(() => parseBoaCsv("Date,Description,Amount,Running Bal.\n")).toThrow("This statement has no transactions.");
  });

  it("uses the first and last transaction dates as the period", () => {
    expect(st.periodStart).toBe("2026-11-03");
    expect(st.periodEnd).toBe("2026-11-22");
  });

  it("flips signs so money out is positive and deposits are negative", () => {
    const payroll = st.txns.find((t) => t.rawDesc.includes("PAYROLL"))!;
    const tj = st.txns.find((t) => t.rawDesc.includes("TRADER JOE"))!;
    expect(payroll.amountCents).toBe(-250000);
    expect(tj.amountCents).toBe(2345);
  });

  it("records file order and the CSV line number", () => {
    expect(st.txns.map((t) => t.ordinal)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(st.txns[0]).toMatchObject({ page: null, line: 9, txnDate: "2026-11-03" });
  });
});
