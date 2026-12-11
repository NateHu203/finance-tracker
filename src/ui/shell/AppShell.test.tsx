import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { migrate } from "@/db/db";
import { openTestDb } from "@/db/sqliteTest";
import { AppRoutes } from "@/App";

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
  it("renders the five nav items in order", async () => {
    await setup("/overview");
    const nav = await screen.findByRole("navigation", { name: "Main" });
    expect(within(nav).getAllByRole("link").map((a) => a.textContent?.replace(/\d+$/, "").trim())).toEqual([
      "Overview", "Transactions", "Categories", "Rules", "Statements",
    ]);
  });

  it("clicking an account opens its transactions", async () => {
    await setup("/overview");
    await userEvent.click(await screen.findByRole("link", { name: /Robinhood Gold/ }));
    expect(await screen.findByRole("heading", { level: 1, name: "Transactions" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Account" })).toHaveValue("1");
  });

  it("with no statements the app opens the welcome screen", async () => {
    await setup("/overview", false);
    expect(await screen.findByRole("heading", { name: "Drop your first statement here" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Main" })).toBeInTheDocument();
  });
});
