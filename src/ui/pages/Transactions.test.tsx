import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildPreview } from "@/core/dedupe";
import type { ParsedStatement, ParsedTxn } from "@/core/types";
import { migrate, type Db } from "@/db/db";
import { commitImport, setSplit } from "@/db/importer";
import { createPerson, existingShas, existingTxns, loadRules } from "@/db/repo";
import { openTestDb } from "@/db/sqliteTest";
import { AppRoutes } from "@/App";

let ord = 0;
const t = (txnDate: string, amountCents: number, rawDesc: string): ParsedTxn => ({ txnDate, amountCents, rawDesc, page: 2, line: 14 + ord, ordinal: ord++ });
const card = (txns: ParsedTxn[]): ParsedStatement => ({ accountName: "Robinhood Gold", periodStart: txns[0].txnDate, periodEnd: txns[txns.length - 1].txnDate, txns });

async function importFile(db: Db, name: string, parsed: ParsedStatement) {
  const preview = buildPreview({ parsed, sha256: name, existingShas: await existingShas(db), existing: await existingTxns(db), rules: await loadRules(db) });
  return commitImport(db, { preview, parsed, file: { name, sha256: name, storedPath: `/s/${name}` }, merchantChoices: {}, uncertainChoices: {} });
}

async function setup(path: string) {
  const db = openTestDb();
  await migrate(db);
  ord = 0;
  const a = await importFile(db, "statement_2026-11.pdf", card([
    t("2026-11-28", 1840, "SWEETGREEN OAKLAND CA"),
    t("2026-11-29", 650, "SQ *HAPPY LEMON"),
    t("2026-11-30", 120000, "PAYMENT THANK YOU"),
  ]));
  ord = 0;
  const b = await importFile(db, "statement_2026-12.pdf", card([t("2026-11-30", 120000, "PAYMENT THANK YOU"), t("2026-12-02", 2410, "UBER *TRIP")]));
  render(<AppRoutes db={db} initialPath={path} today="2026-12-11" />);
  return { db, a, b };
}

describe("Transactions", () => {
  it("shows money received as green income, not crossed out, and switchable", async () => {
    const db = openTestDb();
    await migrate(db);
    ord = 0;
    await importFile(db, "boa.pdf", { ...card([t("2026-11-04", -260000, "Zelle payment from SAM K Conf# a1"), t("2026-11-05", 999, "PURCHASE 1104 APPLE.COM/BILL CA")]), accountName: "BoA Checking" });
    render(<AppRoutes db={db} initialPath="/transactions" today="2026-12-11" />);
    const amount = await screen.findByText("+$2,600.00");
    expect(amount).toHaveClass("text-income");
    expect(amount).not.toHaveClass("line-through");
    // The row, its day total and the page total all read $9.99; none of them is income-green.
    expect(screen.getAllByText("$9.99").some((e) => e.classList.contains("text-income"))).toBe(false);
    expect(screen.getByText("2 transactions")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Income" })).toHaveTextContent("$2,600.00");
    expect(screen.getByRole("group", { name: "Net" })).toHaveTextContent("+$2,590.01");
    await userEvent.click(screen.getByText("Zelle from Sam K"));
    const panel = await screen.findByRole("complementary", { name: "Transaction details" });
    expect(within(panel).queryByRole("checkbox", { name: "Counts as spending" })).toBeNull();
    const toggle = within(panel).getByRole("checkbox", { name: "Counts as income" });
    expect(toggle).toBeChecked();
    await userEvent.click(toggle);
    expect(await screen.findByText("2 transactions, 1 excluded")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Income" })).toBeNull();
  });

  it("shows the account filter from the link", async () => {
    await setup("/transactions?account=1");
    expect(await screen.findByRole("combobox", { name: "Account" })).toHaveValue("1");
  });

  it("leaves excluded payments out of the total", async () => {
    await setup("/transactions");
    const h1 = await screen.findByRole("heading", { level: 1 });
    expect(h1).toHaveTextContent("$49.00");
    expect(screen.getByText("4 transactions, 1 excluded")).toBeInTheDocument();
  });

  it("choosing a category with 'Always' saves a rule", async () => {
    const { db } = await setup("/transactions");
    await userEvent.click(await screen.findByRole("button", { name: "Uncategorized. Choose a category" }));
    const pop = screen.getByRole("dialog", { name: "Choose category" });
    await userEvent.click(within(pop).getByRole("checkbox"));
    await userEvent.click(within(pop).getByRole("button", { name: "Dining" }));
    const rules = await db.all<{ pattern: string }>("SELECT pattern FROM rules WHERE source='user'");
    expect(rules).toEqual([{ pattern: "HAPPY LEMON" }]);
    const row = (await screen.findByRole("link", { name: /^Happy Lemon/ })).closest("li")!;
    expect(await within(row).findByRole("button", { name: "Category: Dining. Change" })).toBeInTheDocument();
  });

  it("the statement filter shows only that file's transactions", async () => {
    const { a } = await setup(`/transactions?statement=${1}`);
    expect(a.statementId).toBe(1);
    await screen.findByRole("heading", { level: 1 });
    const list = screen.getByRole("list", { name: "Transactions" });
    expect(within(list).queryByRole("link", { name: /^Uber/ })).toBeNull();
    expect(within(list).getByRole("link", { name: /^Sweetgreen/ })).toBeInTheDocument();
  });

  it("a transaction found in two files shows both source files", async () => {
    const { db } = await setup("/transactions");
    const [{ id }] = await db.all<{ id: number }>("SELECT id FROM txns WHERE kind='payment'");
    await userEvent.click(await screen.findByRole("link", { name: /Payment Thank You/ }));
    const panel = await screen.findByRole("complementary", { name: "Transaction details" });
    const sources = within(panel).getAllByRole("button", { name: /^View statement_2026-1[12]\.pdf/ });
    expect(sources).toHaveLength(2);
    expect(within(panel).getAllByText("Page 2, line 16")).toHaveLength(1);
    expect(id).toBeGreaterThan(0);
  });

  it("categorizes several selected transactions at once", async () => {
    const { db } = await setup("/transactions");
    await userEvent.click(await screen.findByRole("checkbox", { name: "Select Sweetgreen Oakland" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Happy Lemon" }));
    expect(screen.getByText("2 selected")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Categorize 2" }));
    await userEvent.click(within(screen.getByRole("dialog", { name: "Choose category" })).getByRole("button", { name: "Dining" }));
    // Sweetgreen is already Dining by a built-in rule, so two chips read Dining once Happy Lemon joins it.
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Category: Dining. Change" })).toHaveLength(2));
    const rows = await db.all<{ merchant: string; name: string; category_source: string }>(
      "SELECT t.merchant, c.name, t.category_source FROM txns t JOIN categories c ON c.id = t.category_id WHERE t.merchant IN ('Sweetgreen Oakland', 'Happy Lemon') ORDER BY t.merchant",
    );
    expect(rows).toEqual([
      { merchant: "Happy Lemon", name: "Dining", category_source: "manual" },
      { merchant: "Sweetgreen Oakland", name: "Dining", category_source: "manual" },
    ]);
    expect(screen.queryByText(/selected$/)).toBeNull();
  });

  it("selects a range with shift-click, skipping rows that can't be categorized", async () => {
    await setup("/transactions");
    await userEvent.click(await screen.findByRole("checkbox", { name: "Select Uber" }));
    const user = userEvent.setup();
    await user.keyboard("{Shift>}");
    await user.click(screen.getByRole("checkbox", { name: "Select Sweetgreen Oakland" }));
    await user.keyboard("{/Shift}");
    // Uber, Happy Lemon, Sweetgreen; the card payment between them is excluded and has no checkbox.
    expect(screen.getByText("3 selected")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /Payment/ })).toBeNull();
  });

  it("selects every transaction in view, and clears", async () => {
    await setup("/transactions");
    await userEvent.click(await screen.findByRole("checkbox", { name: "Select Uber" }));
    await userEvent.click(screen.getByRole("button", { name: "Select all 3" }));
    expect(screen.getByText("3 selected")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(screen.queryByText(/selected$/)).toBeNull();
  });
  it("splits several selected transactions with a new person, each in half", async () => {
    const { db } = await setup("/transactions?month=2026-11");
    await userEvent.click(await screen.findByRole("checkbox", { name: "Select Sweetgreen Oakland" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Happy Lemon" }));
    await userEvent.click(screen.getByRole("button", { name: "Split 2" }));
    const pop = screen.getByRole("dialog", { name: "Split each one in half with" });
    expect(pop).toHaveTextContent("You pay $12.45 of $24.90");
    await userEvent.click(within(pop).getByRole("button", { name: "New person" }));
    await userEvent.type(within(pop).getByPlaceholderText("Person name"), "Alex R{Enter}");
    expect(await screen.findByText("of $18.40")).toBeInTheDocument();
    expect(screen.getByText("of $6.50")).toBeInTheDocument();
    expect(screen.getAllByTitle("Split with Alex R")).toHaveLength(2);
    // The row names who it's with; the header adds up their part.
    expect(screen.getAllByText("Alex R", { selector: "li *" }).length).toBeGreaterThanOrEqual(2);
    const split = screen.getByRole("group", { name: "Split" });
    expect(split).toHaveTextContent("Split · their part$12.45");
    expect(split).toHaveTextContent("Alex R$12.45");
    expect(screen.queryByText(/full \$/)).toBeNull();
    expect(await db.all("SELECT split_ways FROM txns WHERE split_ways = 2")).toHaveLength(2);
    expect(screen.queryByText(/selected$/)).toBeNull();
  });

  it("unsplits from the same picker", async () => {
    await setup("/transactions?month=2026-11");
    const pickBoth = async () => {
      await userEvent.click(await screen.findByRole("checkbox", { name: "Select Sweetgreen Oakland" }));
      await userEvent.click(screen.getByRole("checkbox", { name: "Select Happy Lemon" }));
      await userEvent.click(screen.getByRole("button", { name: "Split 2" }));
    };
    await pickBoth();
    expect(screen.queryByRole("button", { name: "Unsplit" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "No one in particular" }));
    expect(await screen.findAllByTitle("Split evenly")).toHaveLength(2);
    await pickBoth();
    await userEvent.click(screen.getByRole("button", { name: "Unsplit" }));
    await screen.findAllByText("$18.40");
    expect(screen.queryAllByTitle("Split evenly")).toHaveLength(0);
    expect(screen.queryByRole("group", { name: "Split" })).toBeNull();
  });
  it("splits one transaction from its detail panel and names who it's with", async () => {
    await setup("/transactions?month=2026-11");
    await userEvent.click(await screen.findByText("Sweetgreen Oakland"));
    const panel = await screen.findByRole("complementary", { name: "Transaction details" });
    await userEvent.click(within(panel).getByRole("checkbox", { name: "Split evenly" }));
    expect(await within(panel).findByText("Your half of $18.40")).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole("button", { name: "With: No one" }));
    await userEvent.click(screen.getByRole("button", { name: "New person" }));
    await userEvent.type(screen.getByPlaceholderText("Person name"), "Alex R{Enter}");
    expect(await within(panel).findByText(/Alex R pays \$9\.20/)).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole("checkbox", { name: "Split evenly" }));
    expect(await within(panel).findByText("$18.40")).toBeInTheDocument();
    expect(within(panel).queryByText(/Your half/)).toBeNull();
  });

  it("marks a Zelle as a repayment: not income, and shows what's still owed", async () => {
    const db = openTestDb();
    await migrate(db);
    ord = 0;
    await importFile(db, "card.pdf", card([t("2026-11-28", 2000, "SWEETGREEN OAKLAND CA")]));
    ord = 0;
    await importFile(db, "boa.pdf", { ...card([t("2026-11-30", -500, "Zelle payment from ALEX R Conf# r1")]), accountName: "BoA Checking" });
    const [{ id }] = await db.all<{ id: number }>("SELECT id FROM txns WHERE amount_cents = 2000");
    await setSplit(db, [id], { personId: await createPerson(db, "Alex R") });
    render(<AppRoutes db={db} initialPath="/transactions" today="2026-12-11" />);
    expect(await screen.findByRole("group", { name: "Income" })).toHaveTextContent("$5.00");
    await userEvent.click(screen.getByText("Zelle from Alex R"));
    const panel = await screen.findByRole("complementary", { name: "Transaction details" });
    await userEvent.click(within(panel).getByRole("button", { name: "Repayment from: Not a repayment" }));
    await userEvent.click(within(screen.getByRole("dialog", { name: "Repayment from" })).getByRole("button", { name: /Alex R/ }));
    expect(await within(panel).findByText("Repayment · not counted as income")).toBeInTheDocument();
    expect(within(panel).getByText("Still owes you").parentElement).toHaveTextContent("$5.00");
    expect(within(panel).getByRole("checkbox", { name: "Counts as income" })).not.toBeChecked();
    expect(screen.queryByText(/\$5\.00 income/)).toBeNull();
  });
});
