import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { migrate } from "@/db/db";
import { openTestDb } from "@/db/sqliteTest";
import { AppRoutes } from "@/App";
import { stubViewport } from "@/test/viewport";

async function setup(path: string, withStatement = true) {
  const db = openTestDb();
  await migrate(db);
  if (withStatement) {
    await db.exec(
      "INSERT INTO statements(account_id,file_name,sha256,stored_path,period_start,period_end,imported_at) VALUES (1,'a.pdf','s','/a','2026-11-01','2026-11-30','2026-12-01')",
    );
  }
  render(<AppRoutes db={db} initialPath={path} today="2026-12-11" />);
  return db;
}

describe("AppShell", () => {
  it("renders the six nav items in order", async () => {
    await setup("/overview");
    const nav = await screen.findByRole("navigation", { name: "Main" });
    expect(within(nav).getAllByRole("link").map((a) => a.textContent?.replace(/\d+$/, "").trim())).toEqual([
      "Overview", "Transactions", "Categories", "Rules", "Statements", "Accounts",
    ]);
  });

  it("clicking an account opens its transactions", async () => {
    await setup("/overview");
    await userEvent.click(await screen.findByRole("link", { name: /Robinhood Gold/ }));
    expect(await screen.findByRole("list", { name: "Transactions" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Account" })).toHaveValue("1");
  });

  it("with no statements the app opens the welcome screen", async () => {
    await setup("/overview", false);
    expect(await screen.findByRole("heading", { name: "Drop your first statement here" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Main" })).toBeInTheDocument();
  });
});

describe("icon rail at half width", () => {
  let restore: () => void;
  beforeEach(() => (restore = stubViewport(800)));
  afterEach(() => restore());

  it("keeps every page reachable by name, with a tooltip", async () => {
    await setup("/overview");
    const nav = await screen.findByRole("navigation", { name: "Main" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("aria-label"))).toEqual(["Overview", "Transactions", "Categories", "Rules", "Statements", "Accounts"]);
    links.forEach((a) => expect(a).toHaveAttribute("title", a.getAttribute("aria-label")));
    expect(nav).not.toHaveTextContent(/\d/);
  });

  it("shows accounts as named card links, with add and import", async () => {
    await setup("/overview");
    const robinhood = await screen.findByRole("link", { name: "Robinhood Gold" });
    expect(robinhood).toHaveAttribute("title", "Robinhood Gold");
    expect(robinhood).not.toHaveTextContent("Robinhood Gold");
    expect(screen.getByRole("link", { name: "Add account" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Import a statement (PDF or CSV)" })).toBeInTheDocument();
  });
});
