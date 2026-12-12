# Split: shared purchases, my share, and who owes what

Short design. Approved in conversation on 2026-12-11.

## Intent

Some purchases aren't only mine. Today every charge counts in full, so the totals overstate what I spent myself. It also shows nothing about what I spent together with someone, or what they still owe me. Nearly all shared spending is with one other person, and it's split evenly.

## Goals

- Mark a charge as split evenly. When it's split, only my half counts toward my totals.
- Optionally name the person I split it with. Names are remembered after the first use.
- Split several transactions at once from the multi-select bar. Each transaction is halved on its own; the combined total is not what gets split.
- Undo a split in the same place, one at a time or in bulk.
- Totals show my share by default. One switch shows full amounts.
- Per person: spent together this month, their part, what they've paid back, and what they still owe.
- An incoming Zelle can be marked as a repayment from a person. A repayment is not income and lowers what that person owes.

## Non-goals

- Custom amounts or percentages.
- Splitting one transaction with several people.
- Multiple users, accounts or sync.
- Settling up, sending requests, or reminders.

## Anti-goals

- Splitting must never change the transaction's real amount, or how imports and dedupe see it. It is a layer on top.
- A split must never make my spending look smaller than it is. An odd cent goes to me.
- No new input fields in the common case. Splitting is one click plus an optional name.

## Approaches considered

- **A. Share only.** A "my share" per transaction, with no people. Smallest, but it can't answer "how much did I spend with Alex" or "what does Alex owe".
- **B. Share plus one person (picked).** A plus an optional person per transaction, per-person totals and repayments. About 40% more work than A. With no person chosen it behaves exactly like A.
- **C. Several people with different amounts per transaction.** About twice the work of B, and rarely needed. Dropped.

Within B, the user simplified further: even splits only, with no amount or percentage entry.

## Decisions

- **Data**
  - `txns` gains `split_ways INTEGER NOT NULL DEFAULT 1` and `person_id INTEGER NULL REFERENCES people(id)`.
  - The new table is `people(id, name UNIQUE COLLATE NOCASE, created_at)`.
  - The UI only ever sets `split_ways` to 1 or 2. The count is kept so an N-way split later is a small change.
- **Meaning of `person_id`**
  - On a charge or refund with `split_ways > 1`, it's the person I split it with.
  - On incoming money (kind `income` or `transfer`, negative amount), it means "repayment from".
  - A repayment row gets `kind = 'transfer'`, `excluded = 1` and `exclude_reason = 'Repayment'`, so it never counts as income.
  - Unmarking a repayment restores `kind = 'income'` with reason `Income`, the same as `setCountsAsIncome(true)`.
- **My share**
  - My share is `amount - floor(amount / ways)` for each of the other ways. For 2 ways that's `ceil(amount / 2)`: $80.01 → $40.01 mine, $40.00 theirs.
  - This is computed in one helper in core, and stats uses it everywhere.
  - Refunds on a split charge are split too, when marked. They aren't linked automatically.
- **Totals**
  - `spendRows` returns `split_ways`.
  - Overview, category totals and the month trend use my share by default.
  - A "My share / Full amount" switch on Overview flips them all. It's remembered in local UI state, not in the database.
- **Per person**
  - Spent together is the full amount of their split charges in the period.
  - Their part is full minus my share.
  - Owes is the sum of their parts over all time, minus all repayments from them.
  - This is shown as a "Split with" section on Overview, one line per person. It is hidden when there are no splits.
- **UI**
  - The transaction detail panel gets a Split toggle, plus a person field that suggests existing names and creates new ones on Enter.
  - A row that is split shows a small Lucide `Users` icon. Its amount shows my share, with the full amount underneath in muted text.
  - Incoming money gets a "Repayment from…" control in the same panel.
  - The multi-select bar gets a "Split" button with the same person picker, and an "Unsplit" option.
  - UI copy is in English, with Lucide icons and no emoji.
- **Excluded rows**
  - Splitting doesn't change `excluded`.
  - An excluded charge stays out of every total, including the per-person totals.

## Left to the builder

- Migration mechanics. `migrate` only runs `CREATE … IF NOT EXISTS` today. It needs a guarded `ALTER TABLE` that checks `pragma table_info`, so existing databases (the real one included) gain the columns. It must be idempotent, and the real DB should be backed up before the first run.
- The exact layout of the per-person lines and the switch, within the existing visual style.
- Whether "Unsplit" is a separate button or a toggle state of "Split" in the bulk bar.
