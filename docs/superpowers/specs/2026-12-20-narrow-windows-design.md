# Narrow windows

## Why
Fina only works from 1000 px wide. Nate wants it usable at half a laptop screen and at phone width too, for example a narrow window beside other work. Both were approved on 2026-12-20. The phone layout follows the phone mockup made for accounts (`.superpowers/brainstorm/53327-1797736781/content/accounts-mobile-v2.html`).

## Goals
- The window can shrink to 380 × 560. Every page stays readable and usable at 1000, 760 and 390 wide.
- At 1000 px and wider, the app looks exactly as it does today.

## Non-goals
- A real iOS app. A real phone app would be a separate project.
- Touch gestures.
- A dark theme.

## Anti-goals
- Text cut mid-word, or a number broken across lines (for example "−" on one line and "$611.55" on the next).
- Horizontal scrolling of a whole page.
- Two code paths for the same page.

## Approaches
1. **One set of components that re-lays itself out by available width.** (chosen)
2. **A separate set of phone components.** Every change would have to be made twice.
3. **Scaling the whole UI down.** The type gets too small to read.

## Design

### Three shells, chosen by window width
| Window width | Shell |
|---|---|
| ≥ 1000 | Today's 214 px sidebar. |
| 720–999 | A 60 px icon rail. Nav items are Lucide icons with the page name as tooltip and accessible name. Accounts show as their card icons, with "+" and the import button below. |
| < 720 | No sidebar. A bottom tab bar, as in the mockup: Overview, Transactions, Accounts, More. **More** is a new page (`/more`) listing Categories, Rules and Statements, with "Import statement" and the update notice. |

- **Title bar.** It is an overlay, so the traffic lights sit at the top left. In phone mode the content gets a 28 px drag strip on top so the traffic lights don't cover anything.
- **Choosing the shell.** A `useShell()` hook reads the window width with `matchMedia` and returns `"full" | "rail" | "phone"`. The DOM is different for each shell, so CSS alone can't switch them.

### Pages re-lay themselves by the width of the content area
`<main>` is a CSS size container, and pages use Tailwind container variants. A page responds to the space it actually has, not to the window: with the rail, the content is about 60 px narrower than the window.

- **Overview.**
  - The month switch and the "Import statement" button share a row, and wrap when there isn't room.
  - The spent / income / net figures wrap as whole units, never mid-number.
  - "By category" and "Recent" stack below about 640 px.
  - The split rows drop "Together" below about 520 px.
- **Transactions.**
  - Filters wrap onto as many rows as they need.
  - The summary figures wrap as whole units.
  - In a narrow content area, a row puts the category chip and the card icon under the merchant name.
- **Categories.** The list and the detail stack below about 640 px: the list as a horizontal strip of category chips, then the detail.
- **Rules.** The "Source" column hides below about 640 px. Below about 480 px, each rule is a two-line row: the text it contains on top, then category and match count.
- **Statements.** Narrow rows show the file name, with the account, period and count on the next line.
- **Accounts.** Two cards per row on a phone, as in the mockup. On a phone, hidden accounts go under a "Hidden" heading instead of fading at the end.

### Dialogs on a phone
- `Modal`, the import dialog and the account dialog become bottom sheets on a phone: full width, rounded top corners, sliding up.
- The transaction detail panel covers the whole content area.
- The statement preview, already near full size, fills the window.

### Window limits
`minWidth` 380 and `minHeight` 560 in `tauri.conf.json`.

## Left to the builder
- Exact icon choices.
- Container thresholds within ±40 px of the ones above.
- Any copy shortening needed to fit, as long as the meaning stays the same.
