# Manual QA checklist

Run against the release build (`npm run tauri build`, then open
`src-tauri/target/release/bundle/macos/Finance.app`). Start from an empty
database: quit the app and move `~/Library/Application Support/com.natehu.finance/`
aside first.

| # | Step | Expected |
|---|------|----------|
| 1 | Open the app with no data. | Welcome screen: "Drop your first statement here", "Choose file", "Statements stay on this Mac. Nothing is uploaded." Sidebar visible; Overview link leads back here. |
| 2 | Drop `tests/fixtures/boa-sample.csv` on the window. | "Import November statement", BoA Checking · boa-sample.csv. Stats: 6 new, 0 already imported, 3 transfers and income excluded. Merchant list shows the ATM / Zelle rows. |
| 3 | Click "Import 6". | Lands on Overview for November. Total counts only the spending rows (Trader Joe's, ATM, Zelle out). |
| 4 | Drop a Robinhood Gold CSV export, the Robinhood PDF statement for an overlapping month, and a BoA checking PDF. | All import. Charges the CSV and PDF share (even dated a day apart) are counted once; importing in the other order gives the same totals. Card payments and brokerage transfers are excluded; money received shows as green income. |
| 5 | Drop `boa-sample.csv` again. | "This file was already imported on <date>." Nothing written. |
| 6 | Drop a PNG or any non-statement file. | "This isn't a Robinhood or BoA statement." Nothing written. |
| 7 | Transactions: on an uncategorized row click "Categorize", tick "Always put … in …", pick a category. | Row shows the category; Rules lists a "You" rule for that text; other rows with the same text change too. |
| 8 | Click a row. | Detail panel on the right: amount, date, category, account, statement text, source file card with page/line, "Counts as spending" toggle, note. "Open" opens the original file in Preview/Numbers. |
| 9 | Untick "Counts as spending". | Row goes strikethrough with an "Excluded" chip; the page total drops by its amount. |
| 10 | Statements: ⋯ → "Undo this import…" on a file. | Confirmation "Remove N transactions that came only from this file?"; after "Undo import" the file and those rows are gone, shared rows stay. |
| 11 | Rules: add a rule, then click "Re-categorize N". | Matching past rows move; rows you categorized by hand don't. |
| 12 | Categories: Rename, Merge into…, New category. | Merge moves transactions and rules, then deletes the merged category. |
| 13 | System Settings → Accessibility → Display → Reduce motion on; reopen Overview. | No line draw, count-up or bar grow; everything appears at once. |
| 14 | Resize the window to its minimum (1000 × 680). | Nothing clipped or overlapping on any page; filters wrap; the detail panel still fits. |
| 15 | Window chrome. | Traffic lights sit in the sidebar's top-left; dragging the sidebar top or page header moves the window; the sidebar is the same light gradient as in the browser preview, in both light and dark system appearance. |

| 16 | Updates: install release N, publish release N+1 (see below), relaunch N. | Sidebar card "Version N+1 is available"; "Update and restart" downloads, restarts into N+1, data unchanged. Offline: no card, no error. |

## Releasing a new version

1. One-time: add the repo secret `TAURI_SIGNING_PRIVATE_KEY` with the contents of
   `~/.tauri/finance-updater.key` (never commit it; keep a backup — without it,
   installed copies can't receive updates).
2. `npm version 0.2.0` (bumps package.json, commits, tags `v0.2.0`), then
   `git push --follow-tags`.
3. GitHub Actions runs the tests, builds and signs the app, and publishes the
   release with `latest.json`. Installed copies offer it at next launch.

## Results

Fill in after each run: date, build commit, and any step that failed.
