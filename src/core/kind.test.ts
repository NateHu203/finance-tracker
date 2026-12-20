import { classifyKind } from "./rules";
import type { Rule } from "./types";

const payRule: Rule = { id: 1, pattern: "PAYMENT THANK YOU", categoryId: null, categoryName: null, exclude: true, source: "builtin" };
const dining: Rule = { id: 2, pattern: "BLUE BOTTLE", categoryId: 1, categoryName: "Dining", exclude: false, source: "builtin" };

describe("classifyKind", () => {
  it("money into savings is income, like checking", () => {
    expect(classifyKind(-500, "savings", null)).toEqual({ kind: "income", excluded: true, reason: "Income" });
  });

  it("checking deposits are income and excluded", () => {
    expect(classifyKind(-250000, "checking", null)).toEqual({ kind: "income", excluded: true, reason: "Income" });
  });
  it("card credits with no exclude rule are refunds that count", () => {
    expect(classifyKind(-1999, "credit_card", null)).toEqual({ kind: "refund", excluded: false, reason: null });
    expect(classifyKind(-1999, "credit_card", dining)).toEqual({ kind: "refund", excluded: false, reason: null });
  });
  it("card payment rule gives an excluded payment", () => {
    expect(classifyKind(120000, "credit_card", payRule)).toEqual({ kind: "payment", excluded: true, reason: "Card payment" });
    expect(classifyKind(-120000, "credit_card", payRule)).toEqual({ kind: "payment", excluded: true, reason: "Card payment" });
  });
  it("exclude rule on checking gives an excluded transfer", () => {
    expect(classifyKind(50000, "checking", payRule)).toEqual({ kind: "transfer", excluded: true, reason: "Transfer" });
  });
  it("everything else is a counted charge", () => {
    expect(classifyKind(650, "credit_card", dining)).toEqual({ kind: "charge", excluded: false, reason: null });
    expect(classifyKind(4000, "checking", null)).toEqual({ kind: "charge", excluded: false, reason: null });
  });
});
