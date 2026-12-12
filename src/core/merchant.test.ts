import { normalizeMerchant, descriptionKey, matchForm, rulePattern } from "./merchant";

describe("normalizeMerchant", () => {
  it.each([
    ["SQ *HAPPY LEMON", "Happy Lemon"],
    ["TST* LOCAL RAMEN", "Local Ramen"],
    ["UBER *TRIP HELP.UBER.COM CA", "Uber"],
    ["UBER   *EATS PENDING", "Uber Eats"],
    ["BLUE BOTTLE #42 OAKLAND CA", "Blue Bottle"],
    ["AMZN Mktp US*2K4LL0ZX1", "Amazon"],
    ["TRADER JOE'S #552", "Trader Joe's"],
    // Bank of America checking descriptions (made-up)
    ["PURCHASE 1028 APPLE.COM/BILL 866-712-7753 CA", "Apple"],
    ["PURCHASE 1111 PAYPAL *VISIBLESERV 402-935-7733 CO", "Visibleserv"],
    ["PURCHASE 1117 DISCORD* NITROMONTHLY DISCORD.COM CA", "Discord"],
    ["CHECKCARD 1104 TRADER JOE'S #552 OAKLAND CA", "Trader Joe's"],
    ["Verra DES:WEB PMTS ID:AB12CD INDN:Alex Sample CO ID:1000000001 WEB", "Verra"],
    ["COMCAST-XFINITY DES:CABLE SVCS ID:7 INDN:Alex *Sample CO ID:2000000002 PPD", "Comcast-Xfinity"],
    ["Zelle payment from SAM K Conf# def456", "Zelle from Sam K"],
    ["Zelle payment to ALEX R Conf# abc123", "Zelle to Alex R"],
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
  // The key is also the pattern an "Always" rule saves, so it must catch the next charge too.
  it("uses only the company of a BoA transfer, not its changing ID or the account holder", () => {
    const a = "Verra DES:WEB PMTS ID:NJR5VG INDN:Alex Sample CO ID:1000000001 WEB";
    const b = "Verra DES:WEB PMTS ID:CKNJVG INDN:Alex Sample CO ID:1000000001 WEB";
    expect(descriptionKey(a)).toBe("VERRA");
    expect(descriptionKey(b)).toBe("VERRA");
  });
  it("drops BoA's 'PURCHASE 1111' prefix and a payment processor's name", () => {
    expect(descriptionKey("PURCHASE 1111 PAYPAL *VISIBLESERV 402-935-7733 CO")).toBe("VISIBLESERV");
    expect(descriptionKey("CHECKCARD 1104 TRADER JOE'S #552 OAKLAND CA")).toBe(descriptionKey("TRADER JOE'S #17"));
  });
  it("drops a dangling dash", () => {
    expect(descriptionKey("TST* PHIN COFFEE HOUSE - ALLSTON MA")).toBe("PHIN COFFEE HOUSE");
  });
});

describe("rulePattern", () => {
  const hits = (pattern: string, raw: string) => matchForm(raw).includes(matchForm(pattern));
  it("is text the next charge at the same place actually contains", () => {
    const p = rulePattern("MCDONALD'S F6839 BRIGHTON MA");
    expect(p).toBe("MCDONALD'S");
    expect(hits(p, "MCDONALD'S F1234 BRIGHTON MA")).toBe(true);
  });
  it("keeps the whole name when nothing is dropped in the middle", () => {
    expect(rulePattern("TST* PHIN COFFEE HOUSE - 857-275-5895 MA")).toBe("PHIN COFFEE HOUSE");
    expect(rulePattern("Verra DES:WEB PMTS ID:NJR5VG INDN:Alex Sample CO ID:1 WEB")).toBe("VERRA");
  });
});
