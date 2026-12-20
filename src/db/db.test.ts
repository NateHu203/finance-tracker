import { migrate } from "./db";
import schema from "./schema.sql?raw";
import { openTestDb } from "./sqliteTest";

describe("migrate", () => {
  it("a fresh database seeds the three accounts with source and color, and six categories in order", async () => {
    const db = openTestDb();
    await migrate(db);
    const accounts = await db.all("SELECT id, name, kind, source, color, hidden FROM accounts ORDER BY id");
    expect(accounts).toEqual([
      { id: 1, name: "Robinhood Gold", kind: "credit_card", source: "robinhood_card", color: "gold", hidden: 0 },
      { id: 2, name: "BoA Checking", kind: "checking", source: "boa_deposit", color: "red", hidden: 0 },
      { id: 3, name: "BoA Credit Card", kind: "credit_card", source: "boa_card", color: "navy", hidden: 0 },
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

  it("an old database is rebuilt in place", async () => {
    const db = openTestDb();
    await db.exec("CREATE TABLE accounts (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, kind TEXT NOT NULL CHECK (kind IN ('credit_card','checking')))");
    await db.exec("INSERT INTO accounts(id, name, kind) VALUES (1, 'Robinhood Gold', 'credit_card'), (2, 'BoA Checking', 'checking'), (3, 'BoA Credit Card', 'credit_card')");
    for (const stmt of schema.split(";").map((s) => s.trim()).filter(Boolean)) await db.exec(stmt);
    await db.exec("INSERT INTO people(id, name, created_at) VALUES (1, 'Alex R', 'x')");
    await db.exec("INSERT INTO statements(id,account_id,file_name,sha256,stored_path,period_start,period_end,imported_at) VALUES (1,2,'a.pdf','abc','/x','2026-11-01','2026-11-30','x')");
    await db.exec("INSERT INTO txns(id,account_id,txn_date,amount_cents,raw_desc,merchant,desc_key,kind,created_at,split_ways,person_id) VALUES (1,2,'2026-11-03',1840,'X','X','X','charge','x',2,1)");
    await db.exec("INSERT INTO txn_sources(txn_id,statement_id,ordinal) VALUES (1,1,0)");
    await migrate(db);
    await migrate(db);
    expect(await db.all("SELECT id, name, source, color FROM accounts ORDER BY id")).toEqual([
      { id: 1, name: "Robinhood Gold", source: "robinhood_card", color: "gold" },
      { id: 2, name: "BoA Checking", source: "boa_deposit", color: "red" },
      { id: 3, name: "BoA Credit Card", source: "boa_card", color: "navy" },
    ]);
    const counts = await db.all("SELECT (SELECT count(*) FROM txns) t, (SELECT count(*) FROM statements) s, (SELECT count(*) FROM txn_sources) ts, (SELECT count(*) FROM people) p");
    expect(counts).toEqual([{ t: 1, s: 1, ts: 1, p: 1 }]);
    expect(await db.all("PRAGMA foreign_key_check")).toEqual([]);
    expect(await db.all("PRAGMA foreign_keys")).toEqual([{ foreign_keys: 1 }]);
    await db.exec("INSERT INTO accounts(name, kind, source, color, sort) VALUES ('Savings', 'savings', 'boa_deposit', 'green', 40)");
    await expect(db.exec("DELETE FROM accounts WHERE id = 2")).rejects.toThrow(/FOREIGN KEY/);
  });

  it("a deleted account is not re-seeded", async () => {
    const db = openTestDb();
    await migrate(db);
    await db.exec("DELETE FROM accounts WHERE id = 3");
    await migrate(db);
    const [{ a }] = await db.all<{ a: number }>("SELECT count(*) a FROM accounts");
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
