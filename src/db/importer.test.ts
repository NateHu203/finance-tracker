import { buildPreview } from "@/core/dedupe";
import { resolveAccount } from "@/test/importHelper";
import type { ParsedStatement, ParsedTxn } from "@/core/types";
import { migrate, type Db } from "./db";
import { openTestDb } from "./sqliteTest";
import { commitImport, pendingRecategorize, reapplyRules, setCategory, setCategoryMany, setCountsAsIncome, setExcluded, setRepayment, setSplit, undoImport } from "./importer";
import { categoryMerchants, createPerson, existingShas, existingTxns, loadRules, spendRows, splitRows } from "./repo";

let ord = 0;
const t = (txnDate: string, amountCents: number, rawDesc: string): ParsedTxn => ({
  txnDate, amountCents, rawDesc, page: 2, line: ord + 10, ordinal: ord++,
});
const card = (txns: ParsedTxn[]): ParsedStatement => ({
  account: { source: "robinhood_card", last4: null, kind: "credit_card" }, periodStart: txns[0].txnDate, periodEnd: txns[txns.length - 1].txnDate, txns,
});

async function importFile(db: Db, parsed: ParsedStatement, sha: string, choices: { merchantChoices?: Record<string, string> } = {}) {
  const account = await resolveAccount(db, parsed);
  const preview = buildPreview({
    parsed, account, sha256: sha, existingShas: await existingShas(db), existing: await existingTxns(db), rules: await loadRules(db),
  });
  return commitImport(db, {
    preview, parsed, accountId: account.id, addLast4: account.addLast4, file: { name: `${sha}.pdf`, sha256: sha, storedPath: `/data/${sha}.pdf` },
    merchantChoices: choices.merchantChoices ?? {}, uncertainChoices: {},
  });
}

const RH = { id: 1, kind: "credit_card" } as const;
const count = async (db: Db, sql: string, params: unknown[] = []) => (await db.all<{ n: number }>(sql, params))[0].n;
const fresh = async () => { const db = openTestDb(); await migrate(db); ord = 0; return db; };

describe("commitImport", () => {
  it("an empty savings statement imports and records its period", async () => {
    const db = await fresh();
    const { lastId: savings } = await db.exec("INSERT INTO accounts(name, kind, source, color, sort) VALUES ('Savings', 'savings', 'boa_deposit', 'green', 40)");
    await db.exec("INSERT INTO account_numbers(account_id, last4) VALUES (?, '9063')", [savings]);
    const parsed: ParsedStatement = { account: { source: "boa_deposit", last4: "9063", kind: "savings" }, periodStart: "2026-10-17", periodEnd: "2026-11-13", txns: [] };
    await importFile(db, parsed, "sav");
    expect(await db.all("SELECT account_id, period_start, period_end FROM statements")).toEqual([{ account_id: savings, period_start: "2026-10-17", period_end: "2026-11-13" }]);
    expect(await count(db, "SELECT count(*) n FROM txns")).toBe(0);
  });

  it("an adopted last 4 is saved with the import", async () => {
    const db = await fresh();
    const parsed: ParsedStatement = { account: { source: "boa_deposit", last4: "2222", kind: "checking" }, periodStart: "2026-11-01", periodEnd: "2026-11-30", txns: [t("2026-11-03", 900, "CORNER BAKERY")] };
    await importFile(db, parsed, "chk");
    expect(await db.all("SELECT account_id, last4 FROM account_numbers")).toEqual([{ account_id: 2, last4: "2222" }]);
  });

  it("a savings charge with no rule is Other, and re-running the rules agrees", async () => {
    const db = await fresh();
    await db.exec("INSERT INTO accounts(name, kind, source, color, sort) VALUES ('Savings', 'savings', 'boa_deposit', 'green', 40)");
    const parsed: ParsedStatement = { account: { source: "boa_deposit", last4: null, kind: "savings" }, periodStart: "2026-11-01", periodEnd: "2026-11-30", txns: [t("2026-11-03", 900, "SOMEWHERE NEW")] };
    await importFile(db, parsed, "s");
    expect(await db.all("SELECT c.name FROM txns t JOIN categories c ON c.id = t.category_id")).toEqual([{ name: "Other" }]);
    expect(await pendingRecategorize(db)).toBe(0);
  });

  it("writes the statement, transactions and their file positions", async () => {
    const db = await fresh();
    const r = await importFile(db, card([t("2026-11-02", 650, "BLUE BOTTLE #42"), t("2026-11-03", 1800, "SQ *HAPPY LEMON")]), "a");
    expect(r.inserted).toBe(2);
    const rows = await db.all<{ merchant: string; name: string | null; category_source: string; page: number; line: number }>(
      `SELECT t.merchant, c.name, t.category_source, s.page, s.line FROM txns t
       LEFT JOIN categories c ON c.id = t.category_id JOIN txn_sources s ON s.txn_id = t.id ORDER BY t.id`,
    );
    expect(rows).toEqual([
      { merchant: "Blue Bottle", name: "Dining", category_source: "rule", page: 2, line: 10 },
      { merchant: "Happy Lemon", name: null, category_source: "none", page: 2, line: 11 },
    ]);
  });

  it("a failure mid-commit leaves nothing behind", async () => {
    const db = await fresh();
    let inserts = 0;
    const flaky: Db = {
      ...db,
      exec: async (sql, params) => {
        if (sql.includes("INSERT INTO txn_sources") && ++inserts === 2) throw new Error("disk full");
        return db.exec(sql, params);
      },
    };
    const parsed = card([t("2026-11-02", 650, "BLUE BOTTLE"), t("2026-11-03", 900, "UBER *TRIP")]);
    const preview = buildPreview({ parsed, account: RH, sha256: "x", existingShas: new Set(), existing: [], rules: await loadRules(db) });
    await expect(
      commitImport(flaky, { preview, parsed, accountId: 1, file: { name: "x.pdf", sha256: "x", storedPath: "/x" }, merchantChoices: {}, uncertainChoices: {} }),
    ).rejects.toThrow("disk full");
    expect(await count(db, "SELECT count(*) n FROM txns")).toBe(0);
    expect(await count(db, "SELECT count(*) n FROM statements")).toBe(0);
  });

  it("links duplicates to the second file instead of inserting them", async () => {
    const db = await fresh();
    await importFile(db, card([t("2026-11-02", 650, "BLUE BOTTLE #42"), t("2026-11-03", 900, "UBER *TRIP")]), "a");
    ord = 0;
    const r = await importFile(db, card([t("2026-11-03", 900, "UBER *TRIP"), t("2026-11-04", 300, "SWEETGREEN")]), "b");
    expect(r.inserted).toBe(1);
    expect(await count(db, "SELECT count(*) n FROM txns")).toBe(3);
    expect(await count(db, "SELECT count(*) n FROM txn_sources")).toBe(4);
  });

  it("a merchant choice saves a user rule and categorizes those rows", async () => {
    const db = await fresh();
    await importFile(db, card([t("2026-11-03", 1800, "SQ *HAPPY LEMON"), t("2026-11-09", 700, "SQ *HAPPY LEMON")]), "a", {
      merchantChoices: { "Happy Lemon": "Dining" },
    });
    const names = await db.all<{ name: string }>("SELECT c.name FROM txns t JOIN categories c ON c.id = t.category_id");
    expect(names.map((n) => n.name)).toEqual(["Dining", "Dining"]);
    expect(await count(db, "SELECT count(*) n FROM rules WHERE source='user' AND pattern='HAPPY LEMON'")).toBe(1);
  });

  it("an uncertain row the user calls 'new' is inserted; 'same' links it", async () => {
    const db = await fresh();
    await importFile(db, card([t("2026-11-02", 1450, "SWEETGREEN"), t("2026-11-05", 990, "CHIPOTLE")]), "a");
    ord = 0;
    const parsed = card([t("2026-11-02", 1450, "DOORDASH"), t("2026-11-05", 990, "CHIPOTLE ONLINE ORDER")]);
    const preview = buildPreview({ parsed, account: RH, sha256: "b", existingShas: await existingShas(db), existing: await existingTxns(db), rules: await loadRules(db) });
    expect(preview.uncertain).toHaveLength(2);
    const [door, chip] = preview.uncertain;
    const r = await commitImport(db, {
      preview, parsed, accountId: 1, file: { name: "b.pdf", sha256: "b", storedPath: "/b" }, merchantChoices: {},
      uncertainChoices: { [door.parsed.ordinal]: "new", [chip.parsed.ordinal]: chip.candidates[0] },
    });
    expect(r.inserted).toBe(1);
    expect(await count(db, "SELECT count(*) n FROM txns")).toBe(3);
  });
});

describe("undoImport", () => {
  it("keeps transactions another file also contains, with their manual edits", async () => {
    const db = await fresh();
    const a = await importFile(db, card([t("2026-11-02", 650, "BLUE BOTTLE"), t("2026-11-03", 900, "UBER *TRIP")]), "a");
    ord = 0;
    await importFile(db, card([t("2026-11-03", 900, "UBER *TRIP"), t("2026-11-04", 300, "SWEETGREEN")]), "b");
    const [{ id: uberId }] = await db.all<{ id: number }>("SELECT id FROM txns WHERE merchant='Uber'");
    const [{ id: other }] = await db.all<{ id: number }>("SELECT id FROM categories WHERE name='Other'");
    await setCategory(db, uberId, other, false);
    await db.exec("UPDATE txns SET note='work trip' WHERE id=?", [uberId]);

    const r = await undoImport(db, a.statementId);
    expect(r).toEqual({ deleted: 1, kept: 1 });
    const left = await db.all<{ merchant: string; category_id: number; note: string | null }>("SELECT merchant, category_id, note FROM txns ORDER BY txn_date");
    expect(left.map((x) => x.merchant)).toEqual(["Uber", "Sweetgreen"]);
    expect(left[0]).toMatchObject({ category_id: other, note: "work trip" });
    expect(await count(db, "SELECT count(*) n FROM statements")).toBe(1);
  });
});

describe("setCategory / reapplyRules / setExcluded", () => {
  it("'Always' creates a user rule that the next import uses", async () => {
    const db = await fresh();
    await importFile(db, card([t("2026-11-03", 1800, "SQ *HAPPY LEMON")]), "a");
    const [{ id }] = await db.all<{ id: number }>("SELECT id FROM txns");
    const [{ id: dining }] = await db.all<{ id: number }>("SELECT id FROM categories WHERE name='Dining'");
    await setCategory(db, id, dining, true);
    ord = 0;
    await importFile(db, card([t("2026-12-01", 1200, "SQ *HAPPY LEMON")]), "b");
    const rows = await db.all<{ category_id: number; category_source: string }>("SELECT category_id, category_source FROM txns ORDER BY id");
    expect(rows).toEqual([{ category_id: dining, category_source: "manual" }, { category_id: dining, category_source: "rule" }]);
  });

  it("reapplyRules re-categorizes rule rows and leaves manual ones", async () => {
    const db = await fresh();
    await importFile(db, card([t("2026-11-02", 650, "TARGET 0012"), t("2026-11-03", 900, "TARGET 0012 #2")]), "a");
    const ids = (await db.all<{ id: number }>("SELECT id FROM txns ORDER BY id")).map((r) => r.id);
    const [{ id: household }] = await db.all<{ id: number }>("SELECT id FROM categories WHERE name='Household'");
    const [{ id: other }] = await db.all<{ id: number }>("SELECT id FROM categories WHERE name='Other'");
    await setCategory(db, ids[1], other, false);
    await db.exec("INSERT INTO rules(pattern, category_id, exclude, source, created_at) VALUES ('TARGET', ?, 0, 'user', 'now')", [household]);
    expect(await reapplyRules(db)).toBe(1);
    const cats = (await db.all<{ category_id: number }>("SELECT category_id FROM txns ORDER BY id")).map((r) => r.category_id);
    expect(cats).toEqual([household, other]);
  });

  it("setExcluded takes a row out of spending and back", async () => {
    const db = await fresh();
    await importFile(db, card([t("2026-11-02", 650, "BLUE BOTTLE")]), "a");
    const [{ id }] = await db.all<{ id: number }>("SELECT id FROM txns");
    await setExcluded(db, id, true);
    expect(await db.all("SELECT excluded, exclude_reason FROM txns")).toEqual([{ excluded: 1, exclude_reason: "Excluded by you" }]);
    await setExcluded(db, id, false);
    expect(await db.all("SELECT excluded FROM txns")).toEqual([{ excluded: 0 }]);
  });

  it("a row you count as spending stays counted when the rules run again", async () => {
    const db = await fresh();
    // A real purchase whose text happens to match the built-in "ONLINE PAYMENT" exclude rule.
    await importFile(db, card([t("2026-11-02", 2500, "ACME ONLINE PAYMENT SVC")]), "a");
    const [{ id, excluded }] = await db.all<{ id: number; excluded: number }>("SELECT id, excluded FROM txns");
    expect(excluded).toBe(1);
    await setExcluded(db, id, false);
    await reapplyRules(db);
    expect(await db.all("SELECT excluded FROM txns")).toEqual([{ excluded: 0 }]);
  });

  it("a row you leave out of spending stays out when the rules run again", async () => {
    const db = await fresh();
    await importFile(db, card([t("2026-11-02", 650, "BLUE BOTTLE")]), "a");
    const [{ id }] = await db.all<{ id: number }>("SELECT id FROM txns");
    await setExcluded(db, id, true);
    await reapplyRules(db);
    expect(await db.all("SELECT excluded FROM txns")).toEqual([{ excluded: 1 }]);
  });
});

describe("setCategoryMany", () => {
  it("sets one category on several rows, and with Always adds a rule per merchant", async () => {
    const db = await fresh();
    await importFile(db, card([t("2026-11-02", 650, "BLUE BOTTLE #4 OAKLAND CA"), t("2026-11-03", 900, "TST* PHIN COFFEE HOUSE - ALLSTON MA")]), "a");
    const ids = (await db.all<{ id: number }>("SELECT id FROM txns ORDER BY id")).map((r) => r.id);
    const [{ id: dining }] = await db.all<{ id: number }>("SELECT id FROM categories WHERE name = 'Dining'");
    await setCategoryMany(db, ids, dining, true);
    expect(await db.all("SELECT category_id, category_source FROM txns")).toEqual([
      { category_id: dining, category_source: "manual" },
      { category_id: dining, category_source: "manual" },
    ]);
    expect(await db.all("SELECT pattern FROM rules WHERE source = 'user' ORDER BY pattern")).toEqual([{ pattern: "BLUE BOTTLE" }, { pattern: "PHIN COFFEE HOUSE" }]);
  });
});

describe("setCountsAsIncome", () => {
  const checking = (txns: ParsedTxn[]): ParsedStatement => ({ ...card(txns), account: { source: "boa_deposit", last4: null, kind: "checking" } });
  it("money received counts as income until you say it isn't, and never as spending", async () => {
    const db = await fresh();
    await importFile(db, checking([t("2026-11-04", -260000, "Zelle payment from SAM K Conf# a1")]), "a");
    const [{ id }] = await db.all<{ id: number }>("SELECT id FROM txns");
    const row = async () => (await db.all<{ kind: string; excluded: number }>("SELECT kind, excluded FROM txns"))[0];
    expect(await row()).toEqual({ kind: "income", excluded: 1 });
    await setCountsAsIncome(db, id, false);
    expect(await row()).toEqual({ kind: "transfer", excluded: 1 });
    await setCountsAsIncome(db, id, true);
    expect(await row()).toEqual({ kind: "income", excluded: 1 });
  });
});

describe("split", () => {
  const checking = (txns: ParsedTxn[]): ParsedStatement => ({ ...card(txns), account: { source: "boa_deposit", last4: null, kind: "checking" } });
  const state = async (db: Db, id: number) =>
    (await db.all("SELECT kind, excluded, exclude_reason, split_ways, person_id FROM txns WHERE id = ?", [id]))[0];
  const idOf = async (db: Db, raw: string) => (await db.all<{ id: number }>("SELECT id FROM txns WHERE raw_desc = ?", [raw]))[0].id;

  it("setSplit halves charges and refunds only, and unsplits", async () => {
    const db = await fresh();
    await importFile(db, card([t("2026-11-28", 1841, "SWEETGREEN OAKLAND CA"), t("2026-11-30", 120000, "PAYMENT THANK YOU")]), "a");
    const charge = await idOf(db, "SWEETGREEN OAKLAND CA");
    const payment = await idOf(db, "PAYMENT THANK YOU");
    const alex = await createPerson(db, " Alex R ");
    await setSplit(db, [charge, payment], { personId: alex });
    expect(await state(db, charge)).toMatchObject({ split_ways: 2, person_id: alex, kind: "charge", excluded: 0 });
    expect(await state(db, payment)).toMatchObject({ split_ways: 1, person_id: null });
    expect((await spendRows(db)).find((r) => r.amountCents === 1841)?.splitWays).toBe(2);
    await setSplit(db, [charge], null);
    expect(await state(db, charge)).toMatchObject({ split_ways: 1, person_id: null });
  });

  it("createPerson reuses a name regardless of case", async () => {
    const db = await fresh();
    expect(await createPerson(db, "alex r")).toBe(await createPerson(db, "Alex R"));
    await expect(createPerson(db, "  ")).rejects.toThrow("Name is empty");
  });

  it("a repayment is not income, survives re-categorize, and unmarking restores income", async () => {
    const db = await fresh();
    await importFile(db, checking([t("2026-12-11", -12000, "Zelle payment from ALEX R Conf# r1")]), "z");
    const id = await idOf(db, "Zelle payment from ALEX R Conf# r1");
    expect(await state(db, id)).toMatchObject({ kind: "income" });
    const alex = await createPerson(db, "Alex R");
    await setRepayment(db, id, alex);
    const repaid = { kind: "transfer", excluded: 1, exclude_reason: "Repayment", person_id: alex };
    expect(await state(db, id)).toMatchObject(repaid);
    await reapplyRules(db);
    expect(await state(db, id)).toMatchObject(repaid);
    expect(await splitRows(db)).toEqual([expect.objectContaining({ personName: "Alex R", amountCents: -12000, excludeReason: "Repayment" })]);
    await setRepayment(db, id, null);
    expect(await state(db, id)).toMatchObject({ kind: "income", excluded: 1, exclude_reason: "Income", person_id: null });
  });

  it("Counts as income clears the repayment's person", async () => {
    const db = await fresh();
    await importFile(db, checking([t("2026-12-11", -12000, "Zelle payment from ALEX R Conf# r1")]), "z");
    const id = await idOf(db, "Zelle payment from ALEX R Conf# r1");
    const alex = await createPerson(db, "Alex R");
    await setRepayment(db, id, alex);
    await setCountsAsIncome(db, id, true);
    expect(await state(db, id)).toMatchObject({ kind: "income", person_id: null });
    await setRepayment(db, id, alex);
    await setCountsAsIncome(db, id, false);
    expect(await state(db, id)).toMatchObject({ kind: "transfer", person_id: null });
  });

  it("setRepayment ignores money that went out", async () => {
    const db = await fresh();
    await importFile(db, card([t("2026-11-28", 1841, "SWEETGREEN OAKLAND CA")]), "a");
    const charge = await idOf(db, "SWEETGREEN OAKLAND CA");
    await setRepayment(db, charge, await createPerson(db, "Alex R"));
    expect(await state(db, charge)).toMatchObject({ kind: "charge", excluded: 0, person_id: null });
  });

  it("'Not a repayment' leaves a transfer that was never a repayment alone", async () => {
    const db = await fresh();
    await importFile(db, checking([t("2026-12-11", -50000, "Zelle payment from ALEX R Conf# r1")]), "z");
    const id = await idOf(db, "Zelle payment from ALEX R Conf# r1");
    await setCountsAsIncome(db, id, false);
    await setRepayment(db, id, null);
    expect(await state(db, id)).toMatchObject({ kind: "transfer", exclude_reason: "Not income (you)" });
  });

  it("a split charge a new rule excludes is unsplit, so it can't halve my spending later", async () => {
    const db = await fresh();
    await importFile(db, card([t("2026-11-28", 8000, "VENMO CASHOUT")]), "a");
    const id = await idOf(db, "VENMO CASHOUT");
    await setSplit(db, [id], { personId: await createPerson(db, "Alex R") });
    await db.exec("INSERT INTO rules(pattern, category_id, exclude, source, created_at) VALUES ('VENMO', NULL, 1, 'user', 'now')");
    await reapplyRules(db);
    expect(await state(db, id)).toMatchObject({ excluded: 1, split_ways: 1, person_id: null });
  });

  it("categoryMerchants counts my share in mine mode", async () => {
    const db = await fresh();
    await importFile(db, card([t("2026-11-28", 8001, "SWEETGREEN OAKLAND CA"), t("2026-11-29", -8001, "SWEETGREEN OAKLAND CA")]), "a");
    const [{ category_id }] = await db.all<{ category_id: number }>("SELECT category_id FROM txns LIMIT 1");
    await db.exec("UPDATE txns SET split_ways = 2");
    await db.exec("UPDATE txns SET amount_cents = 1841 WHERE amount_cents = -8001");
    expect((await categoryMerchants(db, category_id, "2026-11", "mine"))[0].cents).toBe(4001 + 921);
    expect((await categoryMerchants(db, category_id, "2026-11", "full"))[0].cents).toBe(8001 + 1841);
    await db.exec("UPDATE txns SET amount_cents = -8001 WHERE amount_cents = 1841");
    expect((await categoryMerchants(db, category_id, "2026-11", "mine"))[0].cents).toBe(4001 - 4000);
  });
});
