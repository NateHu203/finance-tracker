import { readFileSync } from "node:fs";
import path from "node:path";
import { detectAndParse, UnsupportedFileError } from "./detect";

const enc = (s: string) => new TextEncoder().encode(s);
const NOT_SUPPORTED = "This isn't a Robinhood or BoA statement.";

describe("detectAndParse", () => {
  it("parses a BoA CSV", async () => {
    const bytes = readFileSync(path.join(__dirname, "../../../tests/fixtures/boa-sample.csv"));
    const st = await detectAndParse("stmt.csv", new Uint8Array(bytes));
    expect(st.account).toEqual({ source: "boa_deposit", last4: null, kind: "checking" });
    expect(st.txns).toHaveLength(6);
  });

  it("rejects an image with a clear message", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
    await expect(detectAndParse("x.png", png)).rejects.toThrow(NOT_SUPPORTED);
    await expect(detectAndParse("x.png", png)).rejects.toBeInstanceOf(UnsupportedFileError);
  });

  it("rejects an empty CSV", async () => {
    await expect(detectAndParse("empty.csv", enc(""))).rejects.toThrow(NOT_SUPPORTED);
  });

  it("rejects a CSV from somewhere else", async () => {
    await expect(detectAndParse("other.csv", enc("name,score\nann,3\n"))).rejects.toThrow(NOT_SUPPORTED);
  });

  it("rejects a BoA CSV with a header but no transactions", async () => {
    const csv = 'Date,Description,Amount,Running Bal.\n11/01/2026,Beginning balance as of 11/01/2026,,"4,210.55"\n';
    await expect(detectAndParse("boa.csv", enc(csv))).rejects.toThrow("This statement has no transactions.");
  });

  it.todo("parses the Robinhood sample PDF (needs tests/fixtures/robinhood-sample.pdf)");
});
