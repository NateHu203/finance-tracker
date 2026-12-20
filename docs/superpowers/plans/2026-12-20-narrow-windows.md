# Narrow Windows Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fina is usable from 1000 down to 380 px wide. There are three shells (full sidebar, icon rail, phone tab bar), and pages re-lay themselves by the width of the content area.

**Architecture:**
- A `useShell()` hook picks the shell from the window width with `matchMedia`.
- `<main>` is a CSS size container (`@container`), and pages use Tailwind v4 container variants such as `@max-[640px]:`.
- Structure changes (which shell, the More page, the Hidden section, bottom sheets) are driven from `useShell()` and tested in jsdom. Layout that is CSS only is checked by screenshots at 1000 / 760 / 390.

**Tech Stack:** React 19, Tailwind v4, Tauri 2, Vitest + Testing Library (jsdom has no `matchMedia`: tests stub it).

**Spec:** `docs/superpowers/specs/2026-12-20-narrow-windows-design.md`

## Global Constraints
- At ≥ 1000 px the app is pixel-identical to today. Every existing test passes unchanged.
- UI copy stays in English. Use Lucide line icons; no emoji. Small radii. Colors: income `#1F9D6B`, over `#D64541`, accent `#3B5BDB`.
- `minWidth` 380, `minHeight` 560.
- No number is split across lines, and no page scrolls sideways.
- Use made-up data only in tests and screenshots.

## Review Focus
1. Resizing the window across 1000 and 720 swaps the shell live, without losing the current route or an open dialog.
2. In phone mode the traffic lights never cover a page title or a button.
3. Keyboard and screen reader: every icon in the rail has an accessible name, and the tab bar uses `nav` with links.
4. A long account name or merchant in a narrow row truncates instead of pushing amounts off screen.
5. `useShell()` without `matchMedia` (tests, old webviews) returns `"full"`.

---

### Task 1: Shell hook, container and window limits

**Files:**
- Create: `src/ui/shell/useShell.ts`, `src/ui/shell/useShell.test.tsx`, `src/test/viewport.ts`
- Modify: `src/ui/shell/AppShell.tsx` (add `@container` to `<main>`), `src-tauri/tauri.conf.json`

**Interfaces:**
- Produces `type Shell = "full" | "rail" | "phone"` and `useShell(): Shell`:
  - `full` when `(min-width: 1000px)` matches;
  - `rail` when `(min-width: 720px)` matches;
  - otherwise `phone`;
  - `full` when `matchMedia` is missing.
  - It re-renders on `change`.
- Produces `stubViewport(width: number): () => void` (test helper). It installs a `window.matchMedia` that evaluates `min-width` queries against `width`, and returns a restore function.

- [ ] Tests:
  - `useShell` returns full / rail / phone at 1200 / 800 / 390;
  - it returns full with no `matchMedia`;
  - it switches when the stubbed width changes and a `change` event fires.
- [ ] Run `npx vitest run src/ui/shell/useShell.test.tsx`. Expected: FAIL (no module).
- [ ] Implement. Set `minWidth` 380 and `minHeight` 560.
- [ ] Run the suite. Expected: PASS. Commit `feat: pick the app shell from the window width`.

### Task 2: Icon rail (720–999)

**Files:**
- Modify: `src/ui/shell/AppShell.tsx`
- Test: `src/ui/shell/AppShell.test.tsx`

- [ ] Tests, with `stubViewport(800)`:
  - the Main nav still has six links named Overview…Accounts, each with a `title`;
  - account links are named by the account name;
  - the "Add account" link and the "Import a statement (PDF or CSV)" button exist;
  - the transaction count is not shown in the rail.
- [ ] Run. Expected: FAIL (the count is visible).
- [ ] Implement:
  - the `aside` is 60 px wide;
  - nav icons are `LayoutGrid`, `List`, `Shapes`, `ListFilter`, `FileText`, `CreditCard`;
  - labels move to `aria-label` and `title`;
  - accounts render as `CardIcon` links.
- [ ] Run the suite. Expected: PASS. Commit `feat: icon rail when the window is half width`.

### Task 3: Phone shell with tab bar and More

**Files:**
- Create: `src/ui/pages/More.tsx`
- Modify: `src/ui/shell/AppShell.tsx`, `src/App.tsx`
- Test: `src/ui/shell/AppShell.test.tsx`

- [ ] Tests, with `stubViewport(390)`:
  - no `complementary` sidebar;
  - `navigation` "Main" has exactly four links: Overview, Transactions, Accounts, More;
  - at `/transactions`, the Transactions tab is `aria-current="page"`;
  - at `/categories`, `/rules` and `/statements`, More is current;
  - `/more` shows links Categories, Rules, Statements and a button "Import statement" that calls the file chooser.
- [ ] Run. Expected: FAIL.
- [ ] Implement:
  - the tab bar sits at the bottom of `main`, with an icon above the label (as in the mockup);
  - a 28 px `data-tauri-drag-region` strip goes on top of `main`;
  - `main` gets no margin or rounded corners in phone mode;
  - add the `/more` route.
- [ ] Run the suite. Expected: PASS. Commit `feat: tab bar and More page when the window is phone width`.

### Task 4: Overview and Transactions re-lay by width

**Files:**
- Modify: `src/ui/pages/Overview.tsx`, `src/ui/pages/Transactions.tsx`, `src/ui/kit.tsx` (`PageHeader` wraps)

- [ ] CSS only. Make the changes the spec lists, using container variants. Keep the default (wide) classes as they are.
- [ ] Verify with screenshots of both pages at 1000, 760 and 390 on the dev server. At 1000 they must match before/after shots. Nothing is clipped, no number splits, no sideways scroll (`document.scrollingElement.scrollWidth <= innerWidth`, and the same check for `main`'s scroller).
- [ ] Run the suite. Expected: PASS. Commit `feat: Overview and Transactions fit narrow windows`.

### Task 5: Categories, Rules, Statements

**Files:**
- Modify: `src/ui/pages/Categories.tsx`, `src/ui/pages/Rules.tsx`, `src/ui/pages/Statements.tsx`

- [ ] CSS only, per the spec. Verify with the same screenshots and sideways-scroll check.
- [ ] Run the suite. Expected: PASS. Commit `feat: Categories, Rules and Statements fit narrow windows`.

### Task 6: Accounts on a phone, dialogs as sheets

**Files:**
- Modify: `src/ui/pages/Accounts.tsx`, `src/ui/kit.tsx` (`Modal`), `src/ui/pages/ImportDialog.tsx`, `src/ui/pages/TxnDetail.tsx`
- Test: `src/ui/pages/Accounts.test.tsx`

- [ ] Tests, with `stubViewport(390)`:
  - with one hidden account, a heading "Hidden" exists and the hidden card comes after it;
  - at 1200, there is no "Hidden" heading (the current behavior stays).
- [ ] Run. Expected: FAIL.
- [ ] Implement:
  - two columns on a phone;
  - the Hidden section;
  - `Modal`, the import dialog and the account dialog take a `sheet` style when `useShell() === "phone"` (full width, bottom-anchored, `rounded-t-xl`, slide-up animation);
  - the detail panel goes full width.
- [ ] Verify the dialogs at 390 with screenshots.
- [ ] Run the suite. Expected: PASS. Commit `feat: account cards and dialogs on a phone-width window`.
