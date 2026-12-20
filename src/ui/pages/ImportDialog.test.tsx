import { readFileSync } from "node:fs";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { migrate } from "@/db/db";
import { openTestDb } from "@/db/sqliteTest";
import { AppRoutes } from "@/App";
import type { ParsedStatement } from "@/core/types";

/** Set to hand the dialog a made-up statement instead of parsing the dropped bytes. */
const fake = vi.hoisted(() => ({ parsed: null as unknown }));
vi.mock("@/core/parsers/detect", async (real) => {
  const mod = await real<typeof import("@/core/parsers/detect")>();
  return { ...mod, detectAndParse: (name: string, bytes: Uint8Array) => (fake.parsed ? Promise.resolve(fake.parsed) : mod.detectAndParse(name, bytes)) };
});

const boa = new Uint8Array(readFileSync("tests/fixtures/boa-sample.csv"));

async function setup(path = "/welcome") {
  const db = openTestDb();
  await migrate(db);
  render(<AppRoutes db={db} initialPath={path} today="2026-12-11" />);
  await screen.findByRole("navigation", { name: "Main" });
  return db;
}

function drop(name: string, bytes: Uint8Array<ArrayBuffer>, type = "") {
  const file = new File([bytes.slice()], name, { type });
  fireEvent.drop(screen.getByRole("main"), { dataTransfer: { files: [file], types: ["Files"] } });
}

describe("Import", () => {
  it("a file that isn't a statement shows why and writes nothing", async () => {
    const db = await setup();
    drop("photo.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]), "image/png");
    expect(await screen.findByText("This isn't a Robinhood or BoA statement.")).toBeInTheDocument();
    expect(await db.all("SELECT * FROM statements")).toEqual([]);
  });

  it("importing the BoA sample adds its 6 transactions and opens the overview", async () => {
    const db = await setup();
    drop("stmt.csv", boa);
    expect(await screen.findByRole("heading", { name: "Import November statement" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Import 6" }));
    await waitFor(async () => expect((await db.all<{ n: number }>("SELECT count(*) n FROM txns"))[0].n).toBe(6));
    expect(await screen.findByRole("radiogroup", { name: "Month" })).toBeInTheDocument();
  });

  it("the same file a second time says it was already imported", async () => {
    await setup();
    drop("stmt.csv", boa);
    await userEvent.click(await screen.findByRole("button", { name: "Import 6" }));
    await screen.findByRole("radiogroup", { name: "Month" });
    drop("stmt-again.csv", boa);
    expect(await screen.findByText(/^This file was already imported on [A-Z][a-z]{2} \d{1,2}, \d{4}\.$/)).toBeInTheDocument();
  });

  it("a file whose rows are all already imported can still be added as another source", async () => {
    const db = await setup();
    drop("stmt.csv", boa);
    await userEvent.click(await screen.findByRole("button", { name: "Import 6" }));
    await screen.findByRole("radiogroup", { name: "Month" });
    // Same rows, different file (e.g. the PDF of a month already imported as CSV).
    drop("stmt-copy.csv", new Uint8Array([...boa, 10]));
    await userEvent.click(await screen.findByRole("button", { name: "Add as another source" }));
    await waitFor(async () => expect((await db.all<{ n: number }>("SELECT count(*) n FROM statements"))[0].n).toBe(2));
    expect((await db.all<{ n: number }>("SELECT count(*) n FROM txns"))[0].n).toBe(6);
    expect((await db.all<{ n: number }>("SELECT count(*) n FROM txn_sources"))[0].n).toBe(12);
  });
});

describe("Import asks which account", () => {
  const t = (txnDate: string, amountCents: number, rawDesc: string, ordinal: number) => ({ txnDate, amountCents, rawDesc, page: 1, line: ordinal + 1, ordinal });
  const deposit = (last4: string | null, kind: "checking" | "savings", txns = [t("2026-11-03", 900, "CORNER BAKERY", 0)]): ParsedStatement => ({
    account: { source: "boa_deposit", last4, kind }, periodStart: "2026-11-01", periodEnd: "2026-11-30", txns,
  });
  const fakeDrop = (parsed: ParsedStatement, name = "fake.pdf") => {
    fake.parsed = parsed;
    drop(name, new Uint8Array([Math.floor(Math.random() * 255), 1, 2, 3]));
  };
  afterEach(() => (fake.parsed = null));

  it("an unknown BoA number asks which account", async () => {
    const db = await setup();
    await db.exec("INSERT INTO account_numbers(account_id, last4) VALUES (2, '1111')");
    fakeDrop(deposit("4410", "savings"));
    expect(await screen.findByText("This Bank of America statement is for an account ending in 4410, which none of your accounts uses yet.")).toBeInTheDocument();
    const checking = screen.getByRole("radio", { name: /^BoA Checking/ });
    expect(checking).toHaveTextContent("Add 4410 to this account");
    expect(screen.getByRole("radio", { name: "New account ending in 4410…" })).toBeInTheDocument();
    await userEvent.click(checking);
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await userEvent.click(await screen.findByRole("button", { name: "Import 1" }));
    await waitFor(async () => expect(await db.all("SELECT account_id, last4 FROM account_numbers ORDER BY last4")).toEqual([{ account_id: 2, last4: "1111" }, { account_id: 2, last4: "4410" }]));
    expect(await db.all("SELECT account_id FROM statements")).toEqual([{ account_id: 2 }]);
  });

  it("New account… opens the dialog pre-filled, then continues", async () => {
    const db = await setup();
    await db.exec("INSERT INTO account_numbers(account_id, last4) VALUES (2, '1111')");
    fakeDrop(deposit("4410", "savings"));
    await userEvent.click(await screen.findByRole("radio", { name: "New account ending in 4410…" }));
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    const dialog = await screen.findByRole("dialog", { name: "Add account" });
    expect(within(dialog).getByRole("textbox", { name: "Name" })).toHaveValue("BoA Savings 4410");
    expect(within(dialog).getByRole("combobox", { name: "Type" })).toHaveValue("savings");
    expect(within(dialog).getByRole("combobox", { name: "Statements from" })).toHaveValue("boa_deposit");
    // The file decides where its statements come from; picking another source would strand this one.
    expect(within(dialog).getByRole("combobox", { name: "Statements from" })).toBeDisabled();
    expect(within(dialog).getByRole("list", { name: "Last 4 digits on file" })).toHaveTextContent("••4410");
    expect(within(dialog).getByRole("radio", { name: "Green" })).toHaveAttribute("aria-checked", "true");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("heading", { name: "Import November statement" })).toBeInTheDocument();
    expect(screen.getByText(/BoA Savings 4410 ·/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Import 1" }));
    await waitFor(async () => expect(await db.all("SELECT a.name FROM statements s JOIN accounts a ON a.id = s.account_id")).toEqual([{ name: "BoA Savings 4410" }]));
  });

  it("a CSV with no checking account asks without a number", async () => {
    const db = await setup();
    await db.exec("DELETE FROM accounts WHERE id = 2");
    await db.exec("INSERT INTO accounts(name, kind, source, color, sort) VALUES ('Savings', 'savings', 'boa_deposit', 'green', 40)");
    fakeDrop(deposit(null, "checking"), "stmt.csv");
    expect(await screen.findByText("Which account is this Bank of America statement for?")).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /New account ending in/ })).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "New account…" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^Savings/ })).not.toHaveTextContent("Add");
  });

  it("an empty statement shows its note and imports", async () => {
    const db = await setup();
    fakeDrop(deposit(null, "checking", []));
    expect(await screen.findByText("No transactions in this statement.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Import statement" }));
    await waitFor(async () => expect(await db.all("SELECT account_id, period_end FROM statements")).toEqual([{ account_id: 2, period_end: "2026-11-30" }]));
  });
});
