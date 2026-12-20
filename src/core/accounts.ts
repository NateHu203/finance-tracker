import type { Account, AccountKind, StatementAccount } from "./types";

/** Checking and savings: money in is income, and a charge with no rule falls back to "Other". */
export const isDeposit = (k: AccountKind) => k !== "credit_card";

export type AccountMatch =
  | { accountId: number; addLast4: string | null }
  | { ask: { candidates: Account[]; last4: string | null } };

/**
 * Which account a statement belongs to (spec: account foundation, Goals).
 * 1. same source and one of its last 4s;
 * 2. else the single same-source, same-type account with no numbers yet: it takes this one;
 * 3. else, for a file with no number (the CSVs), the single same-source, same-type account;
 * 4. else ask, offering every account with that source.
 * Never guesses between two accounts.
 */
export function matchAccount(stmt: StatementAccount, accounts: Account[]): AccountMatch {
  const sameSource = accounts.filter((a) => a.source === stmt.source);
  const sameType = sameSource.filter((a) => a.kind === stmt.kind);
  if (stmt.last4) {
    const byNumber = sameSource.filter((a) => a.last4s.includes(stmt.last4!));
    if (byNumber.length === 1) return { accountId: byNumber[0].id, addLast4: null };
    const blank = sameType.filter((a) => a.last4s.length === 0);
    if (byNumber.length === 0 && blank.length === 1) return { accountId: blank[0].id, addLast4: stmt.last4 };
  } else if (sameType.length === 1) {
    return { accountId: sameType[0].id, addLast4: null };
  }
  return { ask: { candidates: sameSource, last4: stmt.last4 } };
}
