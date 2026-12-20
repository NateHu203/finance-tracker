import { render, screen, within } from "@testing-library/react";
import type { Db } from "@/db/db";
import { listAccounts, spendRows, updateAccount } from "@/db/repo";
import { freshDb, importFile, statement } from "@/test/importHelper";
import { AppRoutes } from "@/App";

const show = (db: Db, path: string) => render(<AppRoutes db={db} initialPath={path} today="2026-12-11" />);

async function hide(db: Db, id: number) {
  const a = (await listAccounts(db)).find((x) => x.id === id)!;
  await updateAccount(db, id, { name: a.name, kind: a.kind, source: a.source, color: a.color, hidden: true, last4s: a.last4s });
}

describe("sidebar and nav", () => {
  it("nav has Accounts", async () => {
    show(await freshDb(), "/overview");
    const nav = await screen.findByRole("navigation", { name: "Main" });
    expect(within(nav).getByRole("link", { name: "Accounts" })).toHaveAttribute("href", "/accounts");
  });

  it("hidden accounts leave the sidebar but keep their transactions", async () => {
    const db = await freshDb();
    await importFile(db, "a.pdf", statement([["2026-12-02", 650, "BLUE BOTTLE"]]));
    await hide(db, 1);
    show(db, "/transactions?account=1&month=2026-12");
    expect(await screen.findByRole("link", { name: "BoA Checking" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Robinhood Gold" })).not.toBeInTheDocument();
    const list = await screen.findByRole("list", { name: "Transactions" });
    expect(within(list).getByText("Blue Bottle")).toBeInTheDocument();
    expect((await spendRows(db)).map((r) => r.amountCents)).toEqual([650]);
  });

  it("the Accounts heading has an add button", async () => {
    show(await freshDb(), "/overview");
    expect(await screen.findByRole("link", { name: "Add account" })).toHaveAttribute("href", "/accounts?new=1");
  });
});
