import { isDeposit } from "./accounts";
import { matchForm } from "./merchant";
import type { AccountKind, Rule, TxnKind } from "./types";

/** Longest matching pattern wins; on a tie a user rule beats a builtin. */
export function pickRule(raw: string, rules: Rule[]): Rule | null {
  const hay = matchForm(raw);
  let best: Rule | null = null;
  let bestLen = -1;
  for (const r of rules) {
    const p = matchForm(r.pattern);
    if (!p || !hay.includes(p)) continue;
    if (p.length > bestLen || (p.length === bestLen && r.source === "user" && best?.source !== "user")) {
      best = r;
      bestLen = p.length;
    }
  }
  return best;
}

export interface KindResult {
  kind: TxnKind;
  excluded: boolean;
  reason: string | null;
}

/** Spec 5.4: payments, transfers and checking income never count; card credits are refunds that offset. */
export function classifyKind(amountCents: number, account: AccountKind, rule: Rule | null): KindResult {
  if (rule?.exclude) {
    return account === "credit_card"
      ? { kind: "payment", excluded: true, reason: "Card payment" }
      : { kind: "transfer", excluded: true, reason: "Transfer" };
  }
  if (amountCents < 0) {
    return isDeposit(account)
      ? { kind: "income", excluded: true, reason: "Income" }
      : { kind: "refund", excluded: false, reason: null };
  }
  return { kind: "charge", excluded: false, reason: null };
}
