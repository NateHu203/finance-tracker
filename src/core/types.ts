export type AccountKind = "credit_card" | "checking" | "savings";
export type StatementSource = "boa_deposit" | "boa_card" | "robinhood_card";
export type CardColor = "gold" | "red" | "navy" | "green" | "violet" | "teal" | "graphite" | "slate";
export type TxnKind = "charge" | "refund" | "payment" | "transfer" | "income";
export type CategorySource = "rule" | "manual" | "none";
export type RuleSource = "builtin" | "user";
export interface Account {
  id: number;
  name: string;
  kind: AccountKind;
  /** Which statements this account takes. */
  source: StatementSource;
  color: CardColor;
  /** Hidden from the sidebar only; its transactions still count everywhere. */
  hidden: boolean;
  sort: number;
  /** Last 4 digits the account's statements print; a replaced card adds another. */
  last4s: string[];
}
export interface Category { id: number; name: string; sort: number }

export interface Rule {
  id: number;
  pattern: string;
  categoryId: number | null;
  categoryName: string | null;
  exclude: boolean;
  source: RuleSource;
}

export interface Statement {
  id: number;
  accountId: number;
  fileName: string;
  sha256: string;
  storedPath: string;
  periodStart: string;
  periodEnd: string;
  importedAt: string;
}

export interface Txn {
  id: number;
  accountId: number;
  txnDate: string;
  amountCents: number;
  rawDesc: string;
  merchant: string;
  descKey: string;
  kind: TxnKind;
  categoryId: number | null;
  categorySource: CategorySource;
  excluded: boolean;
  excludeReason: string | null;
  note: string | null;
  /** 1 = not split; 2 = split evenly with someone (Spec: split design). */
  splitWays: number;
  /** On a split charge or refund: who it's split with. On money in: who is paying me back. */
  personId: number | null;
}

/** One row as read from a statement file. amountCents > 0 = money left the account. */
export interface ParsedTxn {
  txnDate: string;
  amountCents: number;
  rawDesc: string;
  /** A clean merchant name when the file gives one; otherwise the app reads one from rawDesc. */
  merchant?: string;
  page: number | null;
  line: number | null;
  ordinal: number;
}

/** What a statement says about the account it belongs to. */
export interface StatementAccount {
  source: StatementSource;
  /** null when the file prints no account number (the CSVs). */
  last4: string | null;
  kind: AccountKind;
}

export interface ParsedStatement {
  account: StatementAccount;
  periodStart: string;
  periodEnd: string;
  txns: ParsedTxn[];
}

export const DEFAULT_CATEGORIES = ["Dining", "Shopping", "Transport", "Household", "Other", "Subscriptions"] as const;
