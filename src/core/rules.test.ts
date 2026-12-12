import { pickRule } from "./rules";
import { BUILTIN_RULES } from "./builtinRules";
import type { Rule } from "./types";

const r = (id: number, pattern: string, categoryName: string | null, extra: Partial<Rule> = {}): Rule => ({
  id, pattern, categoryId: id, categoryName, exclude: false, source: "builtin", ...extra,
});
const builtins: Rule[] = BUILTIN_RULES.map((b, i) => ({
  id: i + 1, pattern: b.pattern, categoryId: null, categoryName: b.category ?? null, exclude: !!b.exclude, source: "builtin",
}));

describe("pickRule", () => {
  it("prefers the longest matching pattern", () => {
    const rules = [r(1, "UBER", "Transport"), r(2, "UBER EATS", "Dining")];
    expect(pickRule("UBER EATS 8805", rules)?.categoryName).toBe("Dining");
    expect(pickRule("UBER *TRIP", rules)?.categoryName).toBe("Transport");
  });

  it("matches case-insensitively", () => {
    expect(pickRule("Blue Bottle Coffee", [r(1, "BLUE BOTTLE", "Dining")])?.id).toBe(1);
  });

  it("lets a user rule beat a builtin of the same length", () => {
    const rules = [r(1, "TARGET", "Shopping"), r(2, "TARGET", "Household", { source: "user" })];
    expect(pickRule("TARGET 00012", rules)?.id).toBe(2);
  });

  it("returns null when nothing matches", () => {
    expect(pickRule("SOME NEW PLACE", [r(1, "UBER", "Transport")])).toBeNull();
  });

  it("excludes card payments with a builtin rule", () => {
    expect(pickRule("PAYMENT THANK YOU", builtins)?.exclude).toBe(true);
    expect(pickRule("AUTOPAY PAYMENT - THANK YOU", builtins)?.exclude).toBe(true);
  });

  it("builtins put common merchants in the default categories", () => {
    expect(pickRule("UBER EATS PENDING", builtins)?.categoryName).toBe("Dining");
    expect(pickRule("UBER *TRIP", builtins)?.categoryName).toBe("Transport");
    expect(pickRule("SPOTIFY USA", builtins)?.categoryName).toBe("Subscriptions");
    expect(pickRule("WHOLEFDS MKT 10234", builtins)?.categoryName).toBe("Household");
    expect(pickRule("AMZN Mktp US*2K4", builtins)?.categoryName).toBe("Shopping");
  });

  it("every builtin category is one of the six defaults", () => {
    const six = ["Dining", "Shopping", "Transport", "Household", "Other", "Subscriptions"];
    for (const b of BUILTIN_RULES) if (b.category) expect(six).toContain(b.category);
  });
});
