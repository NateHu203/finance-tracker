import { migrate } from "./db";
import { openTestDb } from "./sqliteTest";

describe("migrate", () => {
  it("seeds two accounts and six categories in order", async () => {
    const db = openTestDb();
    await migrate(db);
    const accounts = await db.all<{ name: string; kind: string }>("SELECT name, kind FROM accounts ORDER BY id");
    expect(accounts).toEqual([
      { name: "Robinhood Gold", kind: "credit_card" },
      { name: "BoA Checking", kind: "checking" },
    ]);
    const cats = await db.all<{ name: string }>("SELECT name FROM categories ORDER BY sort");
    expect(cats.map((c) => c.name)).toEqual(["Dining", "Shopping", "Transport", "Household", "Other", "Subscriptions"]);
  });

  it("migrate twice does not duplicate seed rows", async () => {
    const db = openTestDb();
    await migrate(db);
    await migrate(db);
    const [{ n }] = await db.all<{ n: number }>("SELECT count(*) n FROM categories");
    const [{ a }] = await db.all<{ a: number }>("SELECT count(*) a FROM accounts");
    expect(n).toBe(6);
    expect(a).toBe(2);
  });

  it("statements.sha256 is unique", async () => {
    const db = openTestDb();
    await migrate(db);
    const ins = "INSERT INTO statements(account_id,file_name,sha256,stored_path,period_start,period_end,imported_at) VALUES (1,'a.pdf','abc','/x','2026-11-01','2026-11-30','2026-12-01')";
    await db.exec(ins);
    await expect(db.exec(ins)).rejects.toThrow(/UNIQUE/);
  });

  it("tx rolls back every write when the callback throws", async () => {
    const db = openTestDb();
    await migrate(db);
    await expect(
      db.tx(async () => {
        await db.exec("INSERT INTO categories(name, sort) VALUES ('Temp', 99)");
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    const rows = await db.all("SELECT * FROM categories WHERE name='Temp'");
    expect(rows).toHaveLength(0);
  });
});
