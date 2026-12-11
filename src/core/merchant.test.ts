import { normalizeMerchant, descriptionKey } from "./merchant";

describe("normalizeMerchant", () => {
  it.each([
    ["SQ *HAPPY LEMON", "Happy Lemon"],
    ["TST* LOCAL RAMEN", "Local Ramen"],
    ["UBER *TRIP HELP.UBER.COM CA", "Uber"],
    ["UBER   *EATS PENDING", "Uber Eats"],
    ["BLUE BOTTLE #42 OAKLAND CA", "Blue Bottle"],
    ["AMZN Mktp US*2K4LL0ZX1", "Amazon"],
    ["TRADER JOE'S #552", "Trader Joe's"],
  ])("%s → %s", (raw, want) => {
    expect(normalizeMerchant(raw)).toBe(want);
  });
});

describe("descriptionKey", () => {
  it("ignores store numbers, case and spacing", () => {
    expect(descriptionKey("Blue Bottle #42 ")).toBe(descriptionKey("BLUE BOTTLE #17"));
    expect(descriptionKey("blue  bottle")).toBe(descriptionKey("BLUE BOTTLE"));
  });
  it("strips a trailing city and state", () => {
    expect(descriptionKey("BLUE BOTTLE #42 OAKLAND CA")).toBe(descriptionKey("BLUE BOTTLE"));
  });
  it("keeps different merchants apart", () => {
    expect(descriptionKey("DOORDASH")).not.toBe(descriptionKey("SWEETGREEN"));
  });
});
