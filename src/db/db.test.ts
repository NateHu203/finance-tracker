import { migrate } from "./db";
import { openTestDb } from "./sqliteTest";

describe("migrate", () => {
  it("seeds three accounts and six categories in order", async () => {
    const db = openTestDb();
    await migrate(db);
    const accounts = await db.all<{ name: string; kind: string }>("SELECT name, kind FROM accounts ORDER BY id");
    expect(accounts).toEqual([
      { name: "Robinhood Gold", kind: "credit_card" },
      { name: "BoA Checking", kind: "checking" },
      { name: "BoA Credit Card", kind: "credit_card" },
    ]);
    const cats = await db.all<{ name: string }>("SELECT name FROM categories ORDER BY sort");
    expect(cats.map((c) => c.name)).toEqual(["Dining", "Shopping", "Transport", "Household", "Other", "Subscriptions"]);
  });

  it("adds the split columns and people table to a v0.1.0 database, keeping its rows", async () => {
    const db = openTestDb();
    // v0.1.0 txns table: no split_ways / person_id, no people table.
    await db.exec(`CREATE TABLE txns (id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL, txn_date TEXT NOT NULL, amount_cents INTEGER NOT NULL,
      raw_desc TEXT NOT NULL, merchant TEXT NOT NULL, desc_key TEXT NOT NULL, kind TEXT NOT NULL, category_id INTEGER,
      category_source TEXT NOT NULL DEFAULT 'none', excluded INTEGER NOT NULL DEFAULT 0, exclude_reason TEXT, note TEXT, created_at TEXT NOT NULL)`);
    await db.exec("INSERT INTO txns(account_id,txn_date,amount_cents,raw_desc,merchant,desc_key,kind,created_at) VALUES (1,'2026-12-01',1840,'X','X','X','charge','x')");
    await migrate(db);
    await migrate(db);
    expect(await db.all("SELECT amount_cents, split_ways, person_id FROM txns")).toEqual([{ amount_cents: 1840, split_ways: 1, person_id: null }]);
    await db.exec("INSERT INTO people(name, created_at) VALUES ('Alex R','x')");
    await expect(db.exec("INSERT INTO people(name, created_at) VALUES ('alex r','x')")).rejects.toThrow(/UNIQUE/);
  });

  it("a fresh database has the split columns", async () => {
    const db = openTestDb();
    await migrate(db);
    const cols = (await db.all<{ name: string }>("SELECT name FROM pragma_table_info('txns')")).map((c) => c.name);
    expect(cols).toEqual(expect.arrayContaining(["split_ways", "person_id"]));
  });

  it("migrate twice does not duplicate seed rows", async () => {
    const db = openTestDb();
    await migrate(db);
    await migrate(db);
    const [{ n }] = await db.all<{ n: number }>("SELECT count(*) n FROM categories");
    const [{ a }] = await db.all<{ a: number }>("SELECT count(*) a FROM accounts");
    expect(n).toBe(6);
    expect(a).toBe(3);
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

describe("builtin rules seed", () => {
  it("seeds every builtin rule once, linked to its category", async () => {
    const db = openTestDb();
    await migrate(db);
    await migrate(db);
    const rows = await db.all<{ pattern: string; name: string | null; exclude: number }>(
      "SELECT r.pattern, c.name, r.exclude FROM rules r LEFT JOIN categories c ON c.id = r.category_id WHERE r.source='builtin'",
    );
    const { BUILTIN_RULES } = await import("@/core/builtinRules");
    expect(rows).toHaveLength(BUILTIN_RULES.length);
    expect(rows.find((r) => r.pattern === "UBER EATS")?.name).toBe("Dining");
    expect(rows.find((r) => r.pattern === "PAYMENT THANK YOU")?.exclude).toBe(1);
  });
});
