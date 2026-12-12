import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { migrate, type Db } from "@/db/db";
import { openTestDb } from "@/db/sqliteTest";
import { AppRoutes } from "@/App";

async function dbWith(rows: Array<[string, number, string]>) {
  const db = openTestDb();
  await migrate(db);
  await db.exec(
    "INSERT INTO statements(id,account_id,file_name,sha256,stored_path,period_start,period_end,imported_at) VALUES (1,1,'a.pdf','s','/a','2026-11-01','2026-12-10','2026-12-11')",
  );
  for (const [date, cents, category] of rows) {
    const { lastId } = await db.exec(
      `INSERT INTO txns(account_id,txn_date,amount_cents,raw_desc,merchant,desc_key,kind,category_id,category_source,excluded,created_at)
       VALUES (1,?,?,?,?,?,'charge',(SELECT id FROM categories WHERE name=?),'rule',0,'x')`,
      [date, cents, category.toUpperCase(), category, category.toUpperCase(), category],
    );
    await db.exec("INSERT INTO txn_sources(txn_id,statement_id,page,line,ordinal) VALUES (?,1,1,1,?)", [lastId, lastId]);
  }
  return db;
}

const show = (db: Db) => render(<AppRoutes db={db} initialPath="/overview" today="2026-12-11" />);

async function addIncome(db: Db, date: string, cents: number) {
  await db.exec(
    `INSERT INTO txns(account_id,txn_date,amount_cents,raw_desc,merchant,desc_key,kind,category_id,category_source,excluded,exclude_reason,created_at)
     VALUES (2,?,?,'ZELLE PAYMENT FROM SAM','Zelle from Sam','ZELLE','income',NULL,'none',1,'Income','x')`,
    [date, cents],
  );
}

describe("Overview", () => {
  it("shows income and the net change next to spending once money received is imported", async () => {
    const db = await dbWith([["2026-11-04", 5000, "Dining"], ["2026-11-20", 7000, "Dining"]]);
    await addIncome(db, "2026-11-05", -260000);
    show(db);
    const income = await screen.findByRole("group", { name: "Income" });
    expect(income).toHaveTextContent("$2,600.00");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("$120.00");
    expect(screen.getByRole("group", { name: "Net" })).toHaveTextContent("+$2,480.00");
  });

  it("this month's income counts even when it arrives after the last purchase", async () => {
    const db = await dbWith([["2026-12-02", 7000, "Dining"]]);
    await addIncome(db, "2026-12-05", -260000);
    show(db);
    expect(await screen.findByRole("group", { name: "Income" })).toHaveTextContent("$2,600.00");
    expect(screen.getByRole("group", { name: "Net" })).toHaveTextContent("+$2,530.00");
  });

  it("shows a net loss with a minus sign", async () => {
    const db = await dbWith([["2026-11-04", 50000, "Dining"]]);
    await addIncome(db, "2026-11-05", -10000);
    show(db);
    expect(await screen.findByRole("group", { name: "Net" })).toHaveTextContent("−$400.00");
  });

  it("leaves income and net out when no money received has been imported", async () => {
    show(await dbWith([["2026-11-04", 5000, "Dining"]]));
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("group", { name: "Income" })).toBeNull();
  });

  it("says the data only runs to the last transaction when the month isn't over", async () => {
    show(await dbWith([["2026-11-04", 5000, "Dining"], ["2026-12-02", 7000, "Dining"], ["2026-12-10", 1500, "Shopping"]]));
    const sub = await screen.findByText((_, el) => el?.tagName === "P" && /^Spent so far in December/.test(el.textContent ?? ""));
    expect(sub).toHaveTextContent("Spent so far in December, $35 more than this point in November · Data through Dec 10");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("$85.00");
  });

  it("with one month of data asks for another and draws no comparison line", async () => {
    const { container } = show(await dbWith([["2026-12-02", 7000, "Dining"]]));
    expect(await screen.findByText("Import two or more months to compare.")).toBeInTheDocument();
    expect(container.querySelector("[data-series='previous']")).toBeNull();
  });

  it("category rows show the category name next to a decorative icon", async () => {
    show(await dbWith([["2026-11-04", 5000, "Dining"], ["2026-12-02", 7000, "Dining"], ["2026-12-03", 1500, "Shopping"]]));
    const list = await screen.findByRole("list", { name: "By category" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("Dining")).toBeInTheDocument();
    expect(within(rows[0]).queryByRole("img")).toBeNull();
    expect(within(rows[1]).getByText("Shopping")).toBeInTheDocument();
  });
  describe("split", () => {
    beforeEach(() => localStorage.clear());
    const withSplit = async () => {
      const db = await dbWith([["2026-12-02", 1841, "Dining"], ["2026-12-03", 1000, "Shopping"]]);
      await db.exec("INSERT INTO people(id,name,created_at) VALUES (1,'Alex R','x')");
      await db.exec("UPDATE txns SET split_ways = 2, person_id = 1 WHERE amount_cents = 1841");
      return db;
    };

    it("counts only my share of split charges, and can show full amounts", async () => {
      show(await withSplit());
      expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("$19.21"); // 921 + 1000
      expect(screen.getByText(/Your share so far in December/)).toBeInTheDocument();
      expect(screen.getByText(/Full amount \$28\.41/)).toBeInTheDocument();
      await userEvent.click(screen.getByRole("radio", { name: "Full amount" }));
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("$28.41");
      expect(localStorage.getItem("finance.shareMode")).toBe("full");
    });

    it("shows who I split with this month and what they owe", async () => {
      show(await withSplit());
      const line = await screen.findByRole("link", { name: /Split with Alex R/ });
      expect(line).toHaveTextContent("1 transaction in December");
      expect(line).toHaveTextContent("Together $18.41");
      expect(line).toHaveTextContent("Alex R’s part $9.20");
      expect(line).toHaveTextContent("Owes you $9.20");
    });

    it("has no Amounts switch and no Split with line when nothing is split", async () => {
      show(await dbWith([["2026-12-02", 1841, "Dining"]]));
      await screen.findByRole("heading", { level: 1 });
      expect(screen.queryByRole("radiogroup", { name: "Amounts" })).toBeNull();
      expect(screen.queryByText(/Split with/)).toBeNull();
    });
  });
});
