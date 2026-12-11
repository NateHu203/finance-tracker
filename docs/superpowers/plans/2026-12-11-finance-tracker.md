# Finance Tracker (Mac) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A local-only macOS app that imports Robinhood Gold card and BoA statements and shows where the money went.

**Architecture:** All domain logic (parsing, de-duplication, rules, statistics) is pure TypeScript under `src/core/`, unit-tested with Vitest against an in-memory SQLite. The UI is React in a Tauri 2 webview, reading and writing SQLite through one small `Db` interface (tauri-plugin-sql in the app, better-sqlite3 in tests). The Rust side only registers plugins.

**Tech Stack:** Tauri 2, React 18 + TypeScript + Vite, Tailwind + shadcn/ui, lucide-react, tauri-plugin-sql (SQLite), plugin-fs / plugin-dialog / plugin-opener, papaparse, pdfjs-dist, Vitest + @testing-library/react, better-sqlite3 (dev only).

**Spec:** `docs/2026-12-11-finance-tracker-design.md`, with wireframes in `docs/wireframes/*.dc.html` and the visual reference `docs/mockup-dashboard.html`. Read all three.

**Project root:** create a new folder outside this scratch workspace (ask the user where; default `~/dev/personal/finance-tracker`). Every path below is relative to it.

## Global Constraints

- macOS only; double-click `.app`; no network at runtime; all data in the app data dir.
- All UI copy is English.
- Icons: Lucide line icons only. Never emoji.
- Font: Satoshi (weights 400/500/700), bundled as local woff2 under `src/assets/fonts/`, not loaded from the web. Fallback `"PingFang SC", -apple-system, system-ui`. Big numbers use weight 500.
- Corners: `border-radius: 0` on every box, button, input, tag, card, dialog and menu. Rounded/circle only for the macOS window frame, merchant avatars, dots, and chart bars.
- Color: red/green only for over/under vs last month. List rows never get a background highlight (hover only).
- Money is integer cents. `amountCents > 0` means money left the account (a charge/debit); `< 0` means money came in (refund, payment, deposit).
- Default categories, in order: Dining, Shopping, Transport, Household, Other, Subscriptions.
- One orchestrated load animation on Overview only; everything respects `prefers-reduced-motion`.

## Review Focus

1. Statement dates without a year (e.g. `12/28` on a Dec–Jan statement): year is inferred from the statement period, never the current year. Test in Task 4.
2. Amount formats `$1,234.56`, `-12.00`, `(12.00)`, `12.00 CR`: all parse to the right signed cents. Test in Task 4.
3. Messy merchant strings (`SQ *HAPPY LEMON`, `TST* LOCAL RAMEN`, `BLUE BOTTLE #42`, `UBER *TRIP HELP.UBER.COM CA`) normalize to a stable merchant name so rules and de-dup still match. Test in Task 3.
4. A file that is not a supported statement (PNG, random PDF, empty CSV, a statement with only a payment) gives a clear message and writes nothing, or a preview of "0 new". Tests in Tasks 5 and 6.
5. Re-importing the same month as PDF after CSV: zero new transactions, and the second file is linked as an extra source. Test in Task 6.

---

## File Structure

```
src/core/
  types.ts            domain types (Account, Category, Rule, Txn, Statement, ParsedTxn, ParsedStatement)
  money.ts            parseAmount, formatCents
  dates.ts            parseStatementDate (year inference)
  merchant.ts         normalizeMerchant, descriptionKey
  rules.ts            pickRule, classifyKind, categorize
  builtinRules.ts     BUILTIN_RULES
  parsers/boaCsv.ts   parseBoaCsv
  parsers/robinhood.ts parseRobinhoodPdf, parseRobinhoodCsv   (blocked on sample)
  parsers/detect.ts   detectAndParse
  dedupe.ts           buildPreview
  stats.ts            pickOverviewMonth, paceSeries, dailyTotals, categoryTotals, categoryHistory
src/db/
  schema.sql          tables
  db.ts               Db interface, migrate, seed
  sqliteTest.ts       better-sqlite3 adapter (tests only)
  tauriDb.ts          tauri-plugin-sql adapter
  repo.ts             all queries used by the UI and import
  importer.ts         commitImport, undoImport, reapplyRules
src/ui/
  shell/AppShell.tsx  window, glass sidebar, dark sheet, nav, account cards, global drop target
  theme.css           tokens, Satoshi @font-face, square corners
  pages/Overview.tsx, Transactions.tsx, TxnDetail.tsx, ImportDialog.tsx,
        FirstLaunch.tsx, Categories.tsx, Rules.tsx, Statements.tsx
  charts/PaceChart.tsx, DailyBars.tsx, ShareBar.tsx, MonthBars.tsx
src-tauri/            Tauri config + plugin registration
tests/fixtures/       boa-sample.csv, robinhood-sample.pdf (supplied by user, redacted)
```

---

### Task 1: Scaffold the app

**Files:**
- Create: Tauri 2 + React + TS + Vite project, `tailwind.config.ts`, `src/ui/theme.css`, `src/assets/fonts/Satoshi-*.woff2`, `vitest.config.ts`, `src-tauri/tauri.conf.json`
- Test: `src/ui/theme.test.ts`

**Interfaces:**
- Produces: `npm test` (Vitest), `npm run tauri dev`, CSS variables `--ink #1B1C1F`, `--muted #5F6166`, `--sheet #0E0F12`, `--panel #15161B`, `--over #F07167`, `--under #5BC495`.

- [ ] **Step 1:** `npm create tauri-app@latest` (React + TS + Vite), add Tailwind, run `npx shadcn@latest init`, set the shadcn `--radius` to `0rem`, add `lucide-react`, register plugins sql (sqlite), fs, dialog, opener in `src-tauri`. Download Satoshi from Fontshare into `src/assets/fonts/` and check its license allows bundling in an app.
- [ ] **Step 2: Write failing test** `theme.test.ts`: read `theme.css` as text; assert it contains `@font-face` with `font-family: "Satoshi"` and a local `url(` (not `http`), and `--radius: 0`.
- [ ] **Step 3:** Run `npx vitest run src/ui/theme.test.ts`. Expected: FAIL.
- [ ] **Step 4:** Write `theme.css` with the tokens above and the `@font-face` rules.
- [ ] **Step 5:** Run the test (expected PASS), then `npm run tauri dev`. Expected: a window opens.
- [ ] **Step 6:** `git init`, commit `chore: scaffold tauri app`.

### Task 2: Database schema, migration, seed

**Files:**
- Create: `src/core/types.ts`, `src/db/schema.sql`, `src/db/db.ts`, `src/db/sqliteTest.ts`, `src/db/tauriDb.ts`
- Test: `src/db/db.test.ts`

**Interfaces:**
- Produces:
  - `interface Db { exec(sql: string, params?: unknown[]): Promise<void>; all<T>(sql: string, params?: unknown[]): Promise<T[]>; tx<T>(fn: () => Promise<T>): Promise<T> }`
  - `migrate(db: Db): Promise<void>` (idempotent, seeds on first run)
  - `openTestDb(): Db`, `openAppDb(): Promise<Db>`
  - Types: `AccountKind = 'credit_card' | 'checking'`; `TxnKind = 'charge' | 'refund' | 'payment' | 'transfer' | 'income'`; `CategorySource = 'rule' | 'manual' | 'none'`.
- Tables:
  - `accounts(id, name, kind)`, seeded with `Robinhood Gold` (credit_card) and `BoA Checking` (checking).
  - `categories(id, name, sort)`, seeded with the six defaults.
  - `rules(id, pattern, category_id NULL, exclude INT, source 'builtin'|'user', created_at)`.
  - `statements(id, account_id, file_name, sha256 UNIQUE, stored_path, period_start, period_end, imported_at)`.
  - `txns(id, account_id, txn_date, amount_cents, raw_desc, merchant, desc_key, kind, category_id NULL, category_source, excluded INT, exclude_reason NULL, note NULL, created_at)`.
  - `txn_sources(txn_id, statement_id, page NULL, line NULL, ordinal, PRIMARY KEY(txn_id, statement_id))`: many-to-many link between transactions and files.

- [ ] **Step 1: Failing tests:**
  - `migrate seeds two accounts and six categories in order`
  - `migrate twice does not duplicate seed rows`
  - `statements.sha256 is unique`
- [ ] **Step 2:** Run `npx vitest run src/db`. Expected: FAIL.
- [ ] **Step 3:** Implement. `tauriDb` wraps `Database.load('sqlite:finance.db')`; `tx` uses `BEGIN` / `COMMIT` / `ROLLBACK`.
- [ ] **Step 4:** Run the tests. Expected: PASS. Commit `feat: schema and migrations`.

### Task 3: Merchant normalization and rules engine

**Files:**
- Create: `src/core/merchant.ts`, `src/core/rules.ts`, `src/core/builtinRules.ts`
- Test: `src/core/merchant.test.ts`, `src/core/rules.test.ts`

**Interfaces:**
- Produces:
  - `normalizeMerchant(raw: string): string`: title-cased display name.
  - `descriptionKey(raw: string): string`: uppercase, collapsed spaces, trailing `#123` / store numbers / city-state stripped; used for de-dup.
  - `pickRule(raw: string, rules: Rule[]): Rule | null`
  - `BUILTIN_RULES: Array<{ pattern: string; category?: string; exclude?: true }>`; migrate seeds them with `source='builtin'`.
- Matching: a rule matches when `raw.toUpperCase()` contains `pattern.toUpperCase()`. If several match, the longest pattern wins; on a tie, `user` beats `builtin`.

- [ ] **Step 1: Failing tests:**
  - `normalizeMerchant('SQ *HAPPY LEMON') === 'Happy Lemon'`
  - `normalizeMerchant('TST* LOCAL RAMEN') === 'Local Ramen'`
  - `normalizeMerchant('UBER *TRIP HELP.UBER.COM CA') === 'Uber'`
  - `descriptionKey('Blue Bottle #42 ') === descriptionKey('BLUE BOTTLE #17')`
  - `pickRule('UBER EATS 8805', [UBER→Transport, UBER EATS→Dining])` returns the Dining rule
  - matching is case-insensitive
  - `pickRule('PAYMENT THANK YOU', BUILTIN)` returns a rule with `exclude` set
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Builtins cover at least: payment and autopay phrases (exclude); Uber, Lyft, MTA, parking (Transport); Uber Eats, DoorDash, coffee and restaurant chains (Dining); Amazon, Target (Shopping); Trader Joe's, Whole Foods, CVS (Household); Spotify, Netflix, Apple.com/bill (Subscriptions).
- [ ] **Step 4:** Run (PASS). Commit `feat: merchant normalization and rules`.

### Task 4: Amounts, dates, transaction kinds

**Files:**
- Create: `src/core/money.ts`, `src/core/dates.ts`; add `classifyKind` to `src/core/rules.ts`
- Test: `src/core/money.test.ts`, `src/core/dates.test.ts`, `src/core/kind.test.ts`

**Interfaces:**
- Produces:
  - `parseAmount(s: string): number`: signed cents.
  - `formatCents(c: number): string`: `$1,234.56`.
  - `parseStatementDate(s: string, period: { start: string; end: string }): string`: ISO `YYYY-MM-DD`.
  - `classifyKind(amountCents: number, account: AccountKind, rule: Rule | null): { kind: TxnKind; excluded: boolean; reason: string | null }`.
- Kind rules (spec 5.4):
  - An exclude rule gives `payment` (credit_card) or `transfer` (checking), with `excluded=true`.
  - Checking with `amountCents < 0` gives `income`, `excluded=true`, reason `'Income'`.
  - Credit card with `amountCents < 0` and no exclude rule gives `refund`, `excluded=false`; it offsets its category.
  - Everything else is `charge`. On checking, an ATM, check or Zelle-out with no rule defaults to category Other.

- [ ] **Step 1: Failing tests:**
  - `parseAmount('$1,234.56') === 123456`
  - `parseAmount('(12.00)') === -1200`
  - `parseAmount('12.00 CR') === -1200`
  - `parseAmount('-12.00') === -1200`
  - `parseStatementDate('12/28', {start:'2026-12-15', end:'2027-01-14'}) === '2026-12-28'`
  - `parseStatementDate('01/03', {start:'2026-12-15', end:'2027-01-14'}) === '2027-01-03'`
  - checking deposit `-250000` gives `{kind:'income', excluded:true, reason:'Income'}`
  - card credit `-1999` with no rule gives `{kind:'refund', excluded:false}`
  - card `+120000` with the PAYMENT rule gives `{kind:'payment', excluded:true}`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run (PASS). Commit `feat: amounts, dates, kinds`.

### Task 5: Parsers (BoA CSV now; Robinhood when the sample arrives)

**Files:**
- Create: `src/core/parsers/boaCsv.ts`, `src/core/parsers/robinhood.ts`, `src/core/parsers/detect.ts`, `tests/fixtures/boa-sample.csv`
- Test: `src/core/parsers/*.test.ts`

**Interfaces:**
- Produces:
  - `type ParsedTxn = { txnDate: string; amountCents: number; rawDesc: string; page: number | null; line: number | null; ordinal: number }`
  - `type ParsedStatement = { accountName: 'Robinhood Gold' | 'BoA Checking'; periodStart: string; periodEnd: string; txns: ParsedTxn[] }`
  - `detectAndParse(fileName: string, bytes: Uint8Array): Promise<ParsedStatement>`: throws `UnsupportedFileError(message)` with a user-facing message.
  - Sign convention: positive means money out. BoA CSV shows debits as negative, so flip the sign.
  - `ordinal` is the row's position in the file (0-based). Page and line come from the PDF text positions (`pdfjs-dist` `getTextContent()` item `transform[5]`, grouped into lines); CSV rows have `page=null` and `line` = CSV row number.

- [ ] **Step 1:** Write `boa-sample.csv` in BoA's export shape: a summary block, a blank line, then `Date,Description,Amount,Running Bal.`, 6 rows including a payroll deposit, a Zelle-out, an ATM withdrawal and a debit-card purchase.
- [ ] **Step 2: Failing tests:**
  - `parseBoaCsv` returns 6 txns, periodStart/End = first/last row dates, and the payroll row has negative cents
  - `detectAndParse('x.png', …)` rejects with message `This isn't a Robinhood or BoA statement.`
  - empty CSV rejects with the same message
- [ ] **Step 3:** Run. Expected: FAIL. Implement `parseBoaCsv` and `detectAndParse`.
- [ ] **Step 4:** Run (PASS). Commit `feat: BoA CSV parser and detection`.
- [ ] **Step 5 (BLOCKED until the user supplies a redacted Robinhood statement):**
  - Save it as `tests/fixtures/robinhood-sample.pdf`, plus `.csv` if Robinhood offers one.
  - Write a test asserting the transaction count, and that the sum of charges and the sum of credits equal the statement's printed summary totals.
  - Then implement `parseRobinhoodPdf` / `parseRobinhoodCsv` and wire them into `detectAndParse`.
  - Record in the test whether page/line positions were available. If not, `line=null` and the UI opens the page only.
  - Commit `feat: Robinhood parser`.

### Task 6: Import preview and de-duplication (pure)

**Files:**
- Create: `src/core/dedupe.ts`
- Test: `src/core/dedupe.test.ts`

**Interfaces:**
- Consumes: `ParsedStatement`, `descriptionKey`, `pickRule`, `classifyKind`.
- Produces:
  - `buildPreview(input: { parsed: ParsedStatement; sha256: string; existingShas: Set<string>; existing: Array<{ id: number; accountName: string; txnDate: string; amountCents: number; descKey: string }>; rules: Rule[] }): ImportPreview`
  - `type ImportPreview = { alreadyImported: boolean; newTxns: PlannedTxn[]; duplicates: Array<{ parsed: ParsedTxn; existingId: number }>; uncertain: Array<{ parsed: ParsedTxn; candidates: number[] }>; excludedCount: number; newMerchants: Array<{ merchant: string; rawDesc: string; amountCents: number }> }`
  - `PlannedTxn = ParsedTxn & { merchant; descKey; kind; excluded; reason; categoryName: string | null }`
- Matching (spec 5.3):
  - The key is `(account, txnDate, amountCents, descKey)`.
  - Same-key rows inside one file are paired with existing rows in order of `ordinal`, so two identical coffees on one day stay two.
  - Same account, date and amount but a different `descKey` goes into `uncertain`.
  - `newMerchants` = new txns with no rule match and not excluded, unique by merchant.
  - Checking-account charges with no rule get `categoryName: 'Other'` (spec 5.4); card charges with no rule get `null`.

- [ ] **Step 1: Failing tests:**
  - same sha256 gives `alreadyImported: true`, with no txns
  - an overlapping file: 3 of 5 rows already exist gives 2 new and 3 duplicates
  - CSV then PDF of the same month: all duplicates, 0 new
  - two identical rows on the same day in a new file, one existing, gives 1 new and 1 duplicate
  - `BLUE BOTTLE #42` vs existing `BLUE BOTTLE #17`, same date and amount, counts as a duplicate (same descKey)
  - same date and amount, `DOORDASH` vs existing `SWEETGREEN`, goes to `uncertain`
  - a statement with only a `PAYMENT THANK YOU` row gives 0 charges, excludedCount 1, and `newMerchants` empty
- [ ] **Step 2:** Run. Expected: FAIL. Implement.
- [ ] **Step 3:** Run (PASS). Commit `feat: import preview and dedupe`.

### Task 7: Commit, undo, re-apply rules (DB)

**Files:**
- Create: `src/db/importer.ts`, `src/db/repo.ts` (only the functions listed here)
- Test: `src/db/importer.test.ts`

**Interfaces:**
- Consumes: `Db`, `ImportPreview`.
- Produces:
  - `commitImport(db, args: { preview: ImportPreview; file: { name: string; sha256: string; storedPath: string }; parsed: ParsedStatement; merchantChoices: Record<string, string>; uncertainChoices: Record<number, 'new' | number> }): Promise<{ statementId: number; inserted: number }>`
  - `undoImport(db, statementId): Promise<{ deleted: number; kept: number }>`
  - `reapplyRules(db): Promise<number>`: returns the count changed.
  - `setCategory(db, txnId, categoryId, alsoCreateRule: boolean): Promise<void>`
  - `setExcluded(db, txnId, excluded: boolean): Promise<void>`
- Behavior:
  - Commit runs in one `tx`.
  - Duplicates get a `txn_sources` row only.
  - Each `merchantChoices` entry creates a user rule (pattern = merchant descKey) and sets `category_source='manual'` on those txns.
  - Undo deletes the statement row and its links, deletes txns left with no source, and keeps txns that still have another source (their category and note untouched).
  - `reapplyRules` skips txns where `category_source='manual'`.

- [ ] **Step 1: Failing tests:**
  - a failure mid-commit (inject a throwing insert) leaves 0 txns and 0 statements
  - commit, then commit an overlapping file, then undo the first: the shared txns survive, linked to the second
  - a manual category on a shared txn survives the undo
  - `setCategory(…, true)` creates a user rule; a later import of the same merchant gets that category
  - `reapplyRules` changes rule-sourced txns and leaves manual ones
- [ ] **Step 2:** Run. Expected: FAIL. Implement.
- [ ] **Step 3:** Run (PASS). Commit `feat: commit, undo, reapply`.

### Task 8: Statistics

**Files:**
- Create: `src/core/stats.ts`
- Test: `src/core/stats.test.ts`

**Interfaces:**
- Input: `Spend = { txnDate: string; amountCents: number; categoryId: number | null; excluded: boolean }[]`. Only rows with `excluded=false` count; refunds are negative and reduce totals.
- Produces:
  - `pickOverviewMonth(spend, months?): { month: 'YYYY-MM'; asOf: string; isComplete: boolean; hasPrevious: boolean }`: the latest calendar month with data. `asOf` = that month's last txn date.
  - `paceSeries(spend, month, asOf): { current: number[]; previous: number[] | null }`: cumulative cents by day. `current` runs through asOf's day; `previous` covers the whole previous month, or is `null` without data.
  - `dailyTotals(spend, month, asOf): Array<number | null>`: one entry per day of the month; `null` after asOf.
  - `categoryTotals(spend, month, asOf): Array<{ categoryId; cents; deltaVsPrevSameDay: number | null }>`: sorted descending.
  - `categoryHistory(spend, categoryId, endMonth, n = 6): Array<{ month; cents }>`

- [ ] **Step 1: Failing tests:**
  - data through Dec 10 gives `{month:'2026-12', asOf:'2026-12-10', isComplete:false}`
  - no December data gives November with `isComplete:true`
  - only one month of data gives `hasPrevious:false` and `paceSeries.previous === null`
  - a $20 refund in Shopping reduces Shopping by 2000
  - excluded payments and income never appear in any total
  - `deltaVsPrevSameDay` compares Dec 1–10 against Nov 1–10
  - February with 28 days gives `dailyTotals` length 28
- [ ] **Step 2:** Run. Expected: FAIL. Implement.
- [ ] **Step 3:** Run (PASS). Commit `feat: stats`.

### Task 9: App shell and visual system

**Files:**
- Create: `src/ui/shell/AppShell.tsx`, `src/App.tsx` (routes), `src/ui/shell/AppShell.test.tsx`

**Interfaces:**
- Consumes and adds to `src/db/repo.ts`: `listAccounts(db): Promise<Account[]>`, `countTxns(db): Promise<number>`, `countStatements(db): Promise<number>`.
- Produces:
  - Routes: `/overview`, `/transactions?account=&statement=&category=&month=&txn=`, `/categories`, `/rules`, `/statements`, `/welcome`.
  - `<AppShell onFilesDropped={(files: File[]) => void}>` accepts a drop anywhere in the window.
- Look (copy from `mockup-dashboard.html`):
  - Translucent sidebar with pastel radial light behind it (use Tauri `windowEffects` / vibrancy, falling back to CSS).
  - Glossy account cards: Robinhood gold gradient `#E9D28A → #B8913A`, BoA red `#E0263E → #9E0F22`, with a shine overlay.
  - Dark content sheet `#0E0F12` with a faint purple top glow.
  - Nav order: Overview, Transactions (with count), Categories, Rules, Statements.
  - Clicking an account card goes to `/transactions?account=<id>`.
  - With 0 statements, show `/welcome`.

- [ ] **Step 1: Failing tests:**
  - renders the five nav items in order
  - clicking `Robinhood Gold` navigates to `/transactions?account=1`
  - with 0 statements, the route resolves to `/welcome`
- [ ] **Step 2:** Run. Expected: FAIL. Implement.
- [ ] **Step 3:** Run (PASS). Run `npm run tauri dev` and compare against the mockup side by side. Commit `feat: app shell`.

### Task 10: Overview

**Files:**
- Create: `src/ui/pages/Overview.tsx`, `src/ui/charts/PaceChart.tsx`, `src/ui/charts/DailyBars.tsx`, `Overview.test.tsx`

**Interfaces:**
- Consumes `pickOverviewMonth`, `paceSeries`, `dailyTotals`, `categoryTotals`. Adds to `repo.ts`: `spendRows(db): Promise<Spend>` and `recentTxns(db, month: string, limit: number): Promise<Txn[]>`.
- Behavior (spec 5.6 item 1, plus mockup v13):
  - Hero: `$2,341.80` at weight 500, with the cents smaller and muted.
  - Subline: `Spent so far in December, $251 more than this point in November`. When `!isComplete`, append ` · Data through Dec 10`. When `!hasPrevious`, replace the comparison with `Import two or more months to compare.` and hide the dashed line.
  - Month switcher: segmented control with a sliding pill over the months that have data.
  - Pace chart: solid current line, dashed previous line, dot at asOf. Hover shows a tooltip (date, cumulative, that day).
  - Daily bars: 4px bars, height = that day's spend, brightest at asOf, 3px dots after asOf. Axis labels `12/1 · Today · 12/15 · 12/31`, placed outside the SVG so they don't stretch.
  - By category: Lucide icon only, in a square muted tile, with `title` and `aria-label` = the category name. Then a share bar, the amount, and the delta (red over, green under).
  - Recent transactions on the right.
  - Load animation: count-up, line draw, bars rise, category bars grow. All off under reduced motion.

- [ ] **Step 1: Failing tests:**
  - with data through Dec 10 and November complete, the text contains `Data through Dec 10`
  - with a single month, the text contains `Import two or more months to compare.` and there is no dashed path
  - category rows contain no visible text name, and each icon has `aria-label` = its name
- [ ] **Step 2:** Run. Expected: FAIL. Implement.
- [ ] **Step 3:** Run (PASS). Visual check against `mockup-dashboard.html`. Commit `feat: overview`.

### Task 11: Transactions and detail

**Files:**
- Create: `src/ui/pages/Transactions.tsx`, `src/ui/pages/TxnDetail.tsx`, `Transactions.test.tsx`

**Interfaces:**
- Consumes `setCategory` and `setExcluded` (Task 7), and the opener plugin. Adds to `repo.ts`: `listTxns(db, f: { q?: string; month?: string; categoryId?: number; accountId?: number; statementId?: number }): Promise<Txn[]>`, `txnSources(db, txnId): Promise<Array<{ statementId: number; fileName: string; storedPath: string; page: number | null; line: number | null }>>`, `setNote(db, txnId, note: string): Promise<void>`.
- Behavior (wireframes `Transactions.dc.html` and `TransactionDetail.dc.html`):
  - Filters: search, month, category, account, statement. The total and count follow the filter.
  - Day group header: 13px, weight 600, `--ink`, light band, top hairline.
  - Category chip click opens a popover with the categories, `+ New category`, and a checkbox `Always put <MERCHANT> in <Category>`.
  - Uncategorized rows show a `+ Categorize` button.
  - Excluded rows show strikethrough and an `Excluded` chip.
  - Row click opens the detail drawer (340px). The list narrows instead of being covered.
  - Drawer: date, category, account, statement text, a source file card per source (`file name`, `Page p, line l`, `Open`), a "Counts as spending" toggle, and a note (autosaved).
  - `Open` copies the stored file to a temp path and opens it with the opener plugin. If a page is known and the file is a PDF, use `#page=p`.

- [ ] **Step 1: Failing tests:**
  - picking Dining with "Always" checked creates a rule
  - an excluded txn is not included in the header total
  - a txn with two sources shows two file cards
  - the statement filter shows only that statement's txns
- [ ] **Step 2:** Run. Expected: FAIL. Implement.
- [ ] **Step 3:** Run (PASS). Commit `feat: transactions`.

### Task 12: Import flow and first launch

**Files:**
- Create: `src/ui/pages/ImportDialog.tsx`, `src/ui/pages/FirstLaunch.tsx`, `ImportDialog.test.tsx`

**Interfaces:**
- Consumes: `detectAndParse`, `buildPreview`, `commitImport`, the fs plugin (copy the file to `appData/statements/<sha256>.<ext>`), `crypto.subtle.digest('SHA-256')`.
- Behavior (wireframe `Import.dc.html`):
  - Title `Import <Month> statement`, with the account, file name and `Change` (account override) under it.
  - Stat strip: `<n> New transactions` (ink), `<n> Already imported`, `<n> Payments excluded` (muted).
  - `<n> new merchants` list with category selects, then `Show <k> more`.
  - The `uncertain` rows are listed with a choice: "Same as existing" or "New".
  - Buttons: `Skip for now` (text) and `Import <n>` (primary).
  - Errors: `UnsupportedFileError` shows its message in the dialog, with no write. `alreadyImported` shows `This file was already imported on <date>.`
  - First launch: full drop zone, `Drop your first statement here`, `Choose file`, `Statements stay on this Mac. Nothing is uploaded.`, `Import two or more months to compare with last month.`

- [ ] **Step 1: Failing tests:**
  - dropping a PNG shows `This isn't a Robinhood or BoA statement.` and writes no statement row
  - dropping the same file twice shows `already imported` the second time
  - clicking `Import 6` on the BoA fixture inserts 6 txns and lands on Overview
- [ ] **Step 2:** Run. Expected: FAIL. Implement.
- [ ] **Step 3:** Run (PASS). Commit `feat: import flow`.

### Task 13: Categories, Rules, Statements pages

**Files:**
- Create: `src/ui/pages/Categories.tsx`, `src/ui/charts/ShareBar.tsx`, `src/ui/charts/MonthBars.tsx`, `src/ui/pages/Rules.tsx`, `src/ui/pages/Statements.tsx`, plus tests
- Modify: `src/db/repo.ts` (add `renameCategory`, `mergeCategory(fromId, intoId)`, `createCategory`, `listRules`, `upsertRule`, `deleteRule`, `listStatements`)

**Interfaces:**
- Behavior (wireframes):
  - **Categories:** share bar (grayscale tones, the selected category darkest) with a legend `Name N%`; a list with amounts; 6-month bars with the current month highlighted; a merchants table (Visits, Amount); `View these N transactions`; Rename / Merge into… / + New category.
  - **Rules:** a table (Merchant contains, Category, Source You/Built-in, Matches); + New rule; a `Re-categorize N` banner that calls `reapplyRules`.
  - **Statements:** a table (File, Account, Period, Transactions, Imported); a row click goes to `/transactions?statement=id`; the `⋯` menu has `View N transactions`, `Open original file` and `Undo this import…`. Undo confirms with `Remove <n> transactions that came only from this file?`

- [ ] **Step 1: Failing tests:**
  - merging Household into Other moves the txns and deletes Household
  - a rule's Matches count equals the txns whose winning rule it is
  - Undo from Statements removes only the sole-source txns (reuses Task 7's behavior through the UI)
- [ ] **Step 2:** Run. Expected: FAIL. Implement.
- [ ] **Step 3:** Run (PASS). Commit `feat: categories, rules, statements`.

### Task 14: Build and manual QA

**Files:**
- Create: `docs/QA.md`

- [ ] **Step 1:** `npm run tauri build`. Expected: `src-tauri/target/release/bundle/macos/*.app` exists and opens by double-click.
- [ ] **Step 2:** Write `docs/QA.md` and run it in the built app:
  - first launch
  - import the BoA fixture
  - import the Robinhood sample
  - import the same file again (0 new)
  - change a category with Always
  - undo an import
  - reduced motion on
  - the window resized to 1000px wide (nothing clipped)
- [ ] **Step 3:** Commit `chore: release build and QA checklist`.
