import { matchForm } from "./merchant";
import type { Rule } from "./types";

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
