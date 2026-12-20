# Account management (part 1 of 5: account foundation)

Status: draft for review, 2026-12-19
Mockup: `.superpowers/brainstorm/53327-1797736781/content/accounts-v3.html` (cards), `accounts-v1.html` (edit dialog, import step)

## Why

Fina's accounts are fixed in code: Robinhood Gold, BoA Checking and BoA Credit Card. Nate wants to add accounts himself, starting with his BoA Savings account. Its statements are rejected today ("This statement has no transactions"). This is the base for four later parts, each with its own design and PR:

2. Statement coverage timeline per account
3. Balances and net worth
4. Credit card details: due date, minimum payment, limit
5. Pairing transfers between his own accounts

Part 1 has to leave room for those. It does not build them.

## Goals

- An **Accounts** page in the main nav. Accounts show as card faces in a grid (mockup v3):
  - Cards keep a real card's proportions, about 170–230px wide.
  - The grid drops to fewer columns as the window narrows. Cards never stretch or squash.
  - Long names are cut with "…". The line under each card (type, transaction count) never wraps.
  - Hidden accounts sit last, faded.
- **Add and edit accounts** in one dialog with these fields:
  - name
  - type: Checking, Savings or Credit card
  - "Statements from": Bank of America checking & savings, Bank of America credit card, or Robinhood card
  - last 4 digits (optional)
  - card color, picked from a fixed set of swatches
  - hide

  An account can be deleted only when it has no statements; otherwise it can only be hidden. The "+" beside the sidebar's Accounts heading opens the same dialog.
- **Imports find their account by themselves.** The parser reports where the statement is from, the account's last 4 digits when the file prints them, and, for BoA deposit statements, whether it is checking or savings. Fina tries these in order:
  1. An account with the same source and the same last 4.
  2. Otherwise, the single account with the same source, the same type and no last 4 yet. Fina adopts it and saves the last 4 onto it.
  3. Otherwise, when the file has no last 4 (the CSVs), the single account with that source.
  4. Otherwise, the import dialog asks first (mockup v1, last screen). It lists the accounts with that source, plus "New account ending in NNNN…". The new-account choice opens the account dialog pre-filled: source, type and last 4 from the file, a suggested name, the next unused color. The import continues once that is saved.
- **BoA Savings statements import.** A statement with no transactions still imports: it records the file and the period. Parts 2 and 3 need that record.
- Everything that looked up an account **by name** now uses its id and stored fields.

## Non-goals

- Coverage, balances, card details and transfer pairing: parts 2–5.
- Any bank connection (SimpleFIN, Plaid): ruled out for cost.
- New banks or new statement formats. "Statements from" lists only the three sources Fina already reads.
- Typing in transactions by hand.
- Moving a statement or transaction from one account to another after import.

## Anti-goals

- Fina must never quietly file a statement into the wrong account. If two accounts could fit, it asks.
- Existing data must survive unchanged. That covers:
  - account ids
  - every transaction, statement, rule, split and person
  - the 239 user rules
- Adding an account must never need a code change again.

## What's true today (from the code)

- `AccountName` is a union of the three names (`src/core/types.ts`). Each parser returns one as `accountName`:
  - `boaPdf`: "BoA Checking"
  - `boaCsv`: "BoA Checking"
  - `boaCardPdf`: "BoA Credit Card"
  - `robinhood.ts`: "Robinhood Gold"
- `migrate()` runs `INSERT OR IGNORE` for the three accounts on every launch (`src/db/db.ts`).
- The `accounts` table has `id, name, kind` with `kind IN ('credit_card','checking')`.
- These places depend on the name:
  - `accountIdByName` (`repo.ts`)
  - `accountKind(name)` and the dedupe pool filter by name (`dedupe.ts`)
  - `CARD_FACE` keyed by name (`AppShell.tsx`)
  - `TxnDetail.tsx`'s `moneyIn` check (`accountName === "BoA Checking"`)
  - `ImportDialog`'s `isCard` and its header
  - `Statements.tsx`
  - `Transactions.tsx`
- Every BoA PDF (checking, savings, card) prints `Account # NNNN NNNN NNNN[ NNNN]`. The last group is the last 4. Deposit statements name the product: checking reads "Adv Plus Banking", savings reads "Advantage Savings". The BoA activity CSV and the Robinhood CSV print no account number. The Robinhood PDF is assumed to print none either. The builder should check that against the made-up fixtures and treat it as no last 4.
- `boaPdf` throws `NO_TRANSACTIONS` when a statement has no rows. That is the error the savings statements hit today.

## Approaches considered

- **A. Accounts become editable data, and imports match automatically.** Picked: automatic matching covers nearly every import, and the app asks only when it can't tell.
- B. Always pick the account by hand on import. Simpler, but adds a step to every import and invites mistakes.
- C. Hard-code BoA Savings as a fourth account. Fastest, but it isn't account management and the next account would need code again.

Layout: Nate chose card faces (B in the mockups) over a list, provided it holds up in a narrow window. Mockup v3 is the agreed version.

## Design

### Data

`accounts` gains these columns:

| Column | Type | Meaning |
|---|---|---|
| `source` | `'boa_deposit' \| 'boa_card' \| 'robinhood_card'` | which statements it takes |
| `color` | TEXT | key into a fixed swatch set |
| `hidden` | INTEGER 0/1 | hidden from the sidebar |
| `sort` | INTEGER | display order |

`kind` also allows `'savings'`.

Last 4 digits live in a child table, `account_numbers(account_id, last4)`, with `UNIQUE(last4, source)` enforced through the account's source (my call: a replacement card prints a new number while the old statements keep the old one, so one account can hold several). The dialog shows them as a list of chips; the first one added is shown on the card face.

SQLite can't change a CHECK constraint in place, so the migration rebuilds the table:

1. Create the new table.
2. Copy the rows, keeping ids.
3. Drop the old table.
4. Rename the new one.

It runs once, only when the old shape is found. The app runs with `PRAGMA foreign_keys = ON` (`src-tauri/src/lib.rs`, `src/db/sqliteTest.ts`) and that pragma can't change inside a transaction, so the rebuild turns foreign keys off, runs its steps in a transaction, checks `PRAGMA foreign_key_check` is empty, then turns them back on. The three existing rows get `source`/`color` from their names, today's card face colors and no last 4. Their last 4 fill in through matching rule 2 on the next import. Foreign keys from `txns` and `statements` keep pointing at the same ids.

Seeding: the three default accounts are inserted only into an **empty** `accounts` table (a fresh install), not on every launch. Otherwise a deleted account would come back.

Swatches (my call): the three current faces (gold, red, navy), plus green for savings, violet, teal, graphite and slate. Each is stored as a key; the CSS gradients live in one map.

### Parsers

`ParsedStatement.accountName` is replaced by `account: { source, last4: string | null, kind: 'checking'|'savings'|'credit_card' }`.

- `boaPdf` reads the last 4 from `Account #`, and sets kind savings when the page names a savings product, otherwise checking.
- A recognised statement with a period and no rows returns `txns: []` instead of throwing, for both `boaPdf` and `boaCardPdf`.
- CSVs still throw `NO_TRANSACTIONS` when empty, because they have no period to record.
- `boaCsv` reports `{ source: 'boa_deposit', last4: null, kind: 'checking' }` (Nate's decision: BoA activity CSVs are checking by default). Matching rule 3 therefore filters by type as well as source, so adding a Savings account never makes CSV imports ask. If there is no checking account with that source, the ask step appears, without a "New account ending in…" number.

### Import

- A new pure function `matchAccount(parsed.account, accounts)` returns either `{ accountId, adoptLast4? }` or `{ ask: candidates }`, following the order in Goals.
- `ImportDialog` shows the ask step before the preview when needed.
- `buildPreview` and `commitImport` take the account id.
- Commit adds the file's last 4 to the account when it was adopted, or when the ask step picked an existing account that didn't have that number yet (a replacement card), in the same transaction. The ask step's existing-account rows say "Add NNNN to this account".
- `buildPreview`'s dedupe pool is filtered by account id.
- `accountKind` comes from the stored `kind`. Savings behaves like checking everywhere `checking` is special-cased (classifyKind, the "Other" default, TxnDetail's money-in check).
- An empty statement shows "No transactions in this statement" and can still be imported.

### UI

- **Nav:** "Accounts" goes after "Statements".
- **Sidebar list:** shows non-hidden accounts in `sort` order. `CardIcon` takes the account's color key, not its name.
- **Accounts page:** the card grid from mockup v3. Under each card: the type on the left; the transaction count on the right ("No txns yet" at zero). Clicking a card opens the edit dialog. The order follows `sort`, set by creation order (reordering isn't in scope).
- **Dialog validation:** the name must be non-empty and unique; each last 4 is exactly 4 digits. Two accounts with the same source and the same last 4 are refused with a clear message.
- **Locked fields (my call):** once an account has statements, its source and type can't be changed (shown read-only with a one-line reason). Changing them would re-classify past transactions. Name, color, hide and last 4 numbers stay editable.
- **Delete:** only offered at zero statements, with a confirm step.
- **Hide (my call):** hiding removes the account from the sidebar only. Its transactions stay in every list and total, so past months don't change. The mockup's checkbox label "Hide from sidebar and totals" becomes "Hide from sidebar".
- **Copy:** in English, per the app's rule.

### Testing

The repo's vitest setup, with made-up data only. Cover these cases:

- migration from the old shape, keeping ids and rows
- each matching rule, including an adopted last 4 and the ask path
- the savings fixture: a made-up empty statement imports with a period
- the page's add, edit and hide flows
- delete blocked when the account has statements

## Left to the builder

- Exact component split, the swatch CSS, and the copy of small messages (English).
- Whether `sort` is spaced (10, 20, …) or dense.
- How the ask step sits inside `ImportDialog`: its own step or an inline panel. The mockup shows it as a step.

## Delivery

Branch `feat/accounts`, cut from `feat/boa-credit-card` (PR #9) rather than main, because it changes the card parser that PR adds. The PR description says it is stacked on #9. Before any write to the real database, back it up with `sqlite3 .backup`, as with earlier migrations.
