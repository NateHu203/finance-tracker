import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Db } from "@/db/db";
import { freshDb, importFile, statement } from "@/test/importHelper";
import { AppRoutes } from "@/App";

const show = (db: Db, path: string) => render(<AppRoutes db={db} initialPath={path} today="2026-12-11" />);
const rowOf = (el: HTMLElement) => el.closest("tr")!;

describe("Categories", () => {
  it("merging Household into Other moves its transactions and deletes Household", async () => {
    const db = await freshDb();
    await importFile(db, "dec.pdf", statement([["2026-12-02", 2345, "TRADER JOE'S #552"], ["2026-12-03", 1200, "CVS PHARMACY"], ["2026-12-04", 900, "SWEETGREEN"]]));
    show(db, "/categories?month=2026-12");
    await userEvent.click(await screen.findByRole("button", { name: /^Household/ }));
    await userEvent.click(screen.getByRole("button", { name: "Merge into…" }));
    const dialog = screen.getByRole("dialog", { name: "Merge Household" });
    await userEvent.selectOptions(within(dialog).getByRole("combobox", { name: "Merge into" }), "Other");
    await userEvent.click(within(dialog).getByRole("button", { name: "Merge" }));
    const rows = await db.all<{ name: string; n: number }>(
      "SELECT c.name, count(t.id) n FROM categories c LEFT JOIN txns t ON t.category_id = c.id WHERE c.name IN ('Household','Other') GROUP BY c.id",
    );
    expect(rows).toEqual([{ name: "Other", n: 2 }]);
    expect(await db.all("SELECT pattern FROM rules WHERE category_id IS NULL AND exclude = 0")).toEqual([]);
  });
});

describe("Rules", () => {
  it("a rule's match count is the transactions it wins", async () => {
    const db = await freshDb();
    await importFile(db, "dec.pdf", statement([["2026-12-02", 2410, "UBER *TRIP"], ["2026-12-03", 1810, "UBER *TRIP HELP.UBER.COM"], ["2026-12-04", 3270, "UBER EATS"]]));
    show(db, "/rules");
    const uber = rowOf(await screen.findByRole("rowheader", { name: "UBER" }));
    const eats = rowOf(screen.getByRole("rowheader", { name: "UBER EATS" }));
    expect(within(uber).getByText("2×")).toBeInTheDocument();
    expect(within(eats).getByText("1×")).toBeInTheDocument();
  });
});

describe("Statements", () => {
  it("undo removes only the transactions that came only from that file", async () => {
    const db = await freshDb();
    await importFile(db, "statement_2026-11.pdf", statement([["2026-11-28", 1840, "SWEETGREEN"], ["2026-11-29", 650, "SQ *HAPPY LEMON"], ["2026-11-30", 120000, "PAYMENT THANK YOU"]]));
    await importFile(db, "statement_2026-12.pdf", statement([["2026-11-30", 120000, "PAYMENT THANK YOU"], ["2026-12-02", 2410, "UBER *TRIP"]]));
    show(db, "/statements");
    await userEvent.click(await screen.findByRole("button", { name: "Actions for statement_2026-11.pdf" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Undo this import…" }));
    const confirm = screen.getByRole("alertdialog");
    expect(confirm).toHaveTextContent("Remove 2 transactions that came only from this file?");
    await userEvent.click(within(confirm).getByRole("button", { name: "Undo import" }));
    await screen.findByRole("rowheader", { name: /^statement_2026-12\.pdf/ });
    expect(screen.queryByRole("rowheader", { name: /^statement_2026-11\.pdf/ })).toBeNull();
    expect((await db.all<{ raw_desc: string }>("SELECT raw_desc FROM txns ORDER BY id")).map((r) => r.raw_desc)).toEqual(["PAYMENT THANK YOU", "UBER *TRIP"]);
  });
});
