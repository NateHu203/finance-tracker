import { act, render, screen, within } from "@testing-library/react";
import { stubViewport } from "@/test/viewport";
import userEvent from "@testing-library/user-event";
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

describe("Accounts page", () => {
  const card = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });

  it("lists accounts as cards with type and count", async () => {
    const db = await freshDb();
    await importFile(db, "a.pdf", statement([["2026-12-02", 650, "BLUE BOTTLE"], ["2026-12-03", 900, "UBER *TRIP"]]));
    show(db, "/accounts");
    expect(await screen.findByRole("heading", { name: "Accounts" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /^Robinhood Gold/ })).toHaveTextContent("Credit card");
    expect(card("Robinhood Gold")).toHaveTextContent("2 txns");
    expect(card("BoA Credit Card")).toHaveTextContent("No txns yet");
    expect(card("BoA Checking")).toHaveTextContent("Checking");
  });

  it("add a savings account", async () => {
    const db = await freshDb();
    show(db, "/accounts");
    await userEvent.click(await screen.findByRole("button", { name: "Add account" }));
    const dialog = screen.getByRole("dialog", { name: "Add account" });
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Name" }), "BoA Savings");
    await userEvent.selectOptions(within(dialog).getByRole("combobox", { name: "Type" }), "Savings");
    await userEvent.selectOptions(within(dialog).getByRole("combobox", { name: "Statements from" }), "boa_deposit");
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Last 4 digits" }), "9063");
    await userEvent.click(within(dialog).getByRole("radio", { name: "Green" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("button", { name: /^BoA Savings/ })).toHaveTextContent("••9063");
    expect((await listAccounts(db)).find((a) => a.name === "BoA Savings")).toMatchObject({ kind: "savings", source: "boa_deposit", color: "green", last4s: ["9063"] });
  });

  it("type and source are read-only once there are statements", async () => {
    const db = await freshDb();
    await importFile(db, "a.pdf", statement([["2026-12-02", 650, "BLUE BOTTLE"]]));
    show(db, "/accounts");
    await userEvent.click(await screen.findByRole("button", { name: /^Robinhood Gold/ }));
    const dialog = screen.getByRole("dialog", { name: "Edit Robinhood Gold" });
    expect(within(dialog).getByRole("combobox", { name: "Type" })).toBeDisabled();
    expect(within(dialog).getByRole("combobox", { name: "Statements from" })).toBeDisabled();
    expect(dialog).toHaveTextContent("Type and source are locked because this account has statements.");
    expect(within(dialog).queryByRole("button", { name: "Delete account" })).not.toBeInTheDocument();
  });

  it("errors show in the dialog", async () => {
    const db = await freshDb();
    show(db, "/accounts");
    await userEvent.click(await screen.findByRole("button", { name: "Add account" }));
    const dialog = screen.getByRole("dialog", { name: "Add account" });
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Name" }), "BoA Checking");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Another account is already called BoA Checking.");
  });

  it("delete is only offered with no statements, and asks first", async () => {
    const db = await freshDb();
    show(db, "/accounts");
    await userEvent.click(await screen.findByRole("button", { name: /^BoA Credit Card/ }));
    const dialog = screen.getByRole("dialog", { name: "Edit BoA Credit Card" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete account" }));
    expect(dialog).toHaveTextContent("Delete BoA Credit Card? This can't be undone.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await screen.findByRole("heading", { name: "Accounts" });
    expect(screen.queryByRole("button", { name: /^BoA Credit Card/ })).not.toBeInTheDocument();
    expect((await listAccounts(db)).map((a) => a.name)).toEqual(["Robinhood Gold", "BoA Checking"]);
  });

  it("?new=1 opens the add dialog", async () => {
    show(await freshDb(), "/accounts?new=1");
    expect(await screen.findByRole("dialog", { name: "Add account" })).toBeInTheDocument();
  });

  it("hidden accounts are listed last, marked Hidden", async () => {
    const db = await freshDb();
    await hide(db, 1);
    show(db, "/accounts");
    const cards = await screen.findAllByRole("button", { name: /••|txns/ });
    expect(cards.at(-1)).toHaveTextContent(/^Robinhood Gold.*Hidden/);
  });
});

describe("Accounts at phone width", () => {
  let restore: (next?: number) => void;
  afterEach(() => restore?.());

  it("hidden accounts sit under a Hidden heading", async () => {
    restore = stubViewport(390);
    const db = await freshDb();
    await hide(db, 1);
    show(db, "/accounts");
    const heading = await screen.findByRole("heading", { name: "Hidden" });
    const hidden = screen.getByRole("button", { name: /Robinhood Gold/ });
    expect(heading.compareDocumentPosition(hidden) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const shown = screen.getByRole("button", { name: /BoA Checking/ });
    expect(heading.compareDocumentPosition(shown) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it("a wide window keeps hidden cards in the one grid", async () => {
    restore = stubViewport(1200);
    const db = await freshDb();
    await hide(db, 1);
    show(db, "/accounts");
    await screen.findByRole("button", { name: /Robinhood Gold/ });
    expect(screen.queryByRole("heading", { name: "Hidden" })).toBeNull();
  });

  it("the account dialog is a bottom sheet", async () => {
    restore = stubViewport(390);
    show(await freshDb(), "/accounts?new=1");
    expect(await screen.findByRole("dialog")).toHaveAttribute("data-sheet", "true");
  });
});

describe("resizing the window", () => {
  let restore: (next?: number) => void;
  afterEach(() => restore?.());

  it("an open dialog and what was typed survive a shell change", async () => {
    restore = stubViewport(1200);
    show(await freshDb(), "/accounts");
    await userEvent.click(await screen.findByRole("button", { name: /Robinhood Gold/ }));
    const name = within(screen.getByRole("dialog")).getByRole("textbox", { name: "Name" });
    await userEvent.clear(name);
    await userEvent.type(name, "Travel card");
    act(() => restore(800));
    act(() => restore(390));
    expect(within(screen.getByRole("dialog")).getByRole("textbox", { name: "Name" })).toHaveValue("Travel card");
  });
});
