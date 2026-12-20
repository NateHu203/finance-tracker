import { freshDb, importFile, statement } from "@/test/importHelper";
import { AccountError, accountStats, createAccount, deleteAccount, listAccounts, updateAccount, type AccountInput } from "./repo";

const savings: AccountInput = { name: "BoA Savings", kind: "savings", source: "boa_deposit", color: "green", hidden: false, last4s: ["9063"] };
const byName = async (db: Awaited<ReturnType<typeof freshDb>>, name: string) => (await listAccounts(db)).find((a) => a.name === name)!;

describe("account edits", () => {
  it("create then update keeps numbers in step", async () => {
    const db = await freshDb();
    const id = await createAccount(db, { ...savings, last4s: ["1111"] });
    expect(await byName(db, "BoA Savings")).toMatchObject({ id, kind: "savings", color: "green", hidden: false, last4s: ["1111"], sort: 40 });
    await updateAccount(db, id, { ...savings, name: "Rainy Day", last4s: ["2222", "3333"] });
    expect(await byName(db, "Rainy Day")).toMatchObject({ id, last4s: ["2222", "3333"] });
  });

  it("refuses an empty name", async () => {
    const db = await freshDb();
    await expect(createAccount(db, { ...savings, name: "  " })).rejects.toThrow(new AccountError("Give the account a name."));
  });

  it("name check ignores case", async () => {
    const db = await freshDb();
    await expect(createAccount(db, { ...savings, name: "boa checking" })).rejects.toThrow(new AccountError("Another account is already called boa checking."));
  });

  it("refuses a last 4 that isn't four numbers", async () => {
    const db = await freshDb();
    await expect(createAccount(db, { ...savings, last4s: ["90a3"] })).rejects.toThrow(new AccountError("Last 4 digits are four numbers, like 4821."));
  });

  it("refuses a last 4 another account of the same source uses", async () => {
    const db = await freshDb();
    await createAccount(db, savings);
    await expect(createAccount(db, { ...savings, name: "Other", kind: "checking" })).rejects.toThrow(new AccountError("BoA Savings already uses ••9063 for these statements."));
    // A different source may reuse the digits.
    await createAccount(db, { ...savings, name: "Some card", kind: "credit_card", source: "boa_card" });
  });

  it("type and source can't change once the account has statements", async () => {
    const db = await freshDb();
    await importFile(db, "a.pdf", statement([["2026-11-02", 650, "BLUE BOTTLE"]]));
    const rh = await byName(db, "Robinhood Gold");
    const input: AccountInput = { name: rh.name, kind: rh.kind, source: rh.source, color: rh.color, hidden: false, last4s: [] };
    await expect(updateAccount(db, rh.id, { ...input, kind: "checking" })).rejects.toThrow(new AccountError("This account has statements, so its type and source can't change."));
    await updateAccount(db, rh.id, { ...input, name: "RH Gold", color: "violet", hidden: true });
    expect(await byName(db, "RH Gold")).toMatchObject({ color: "violet", hidden: true });
  });

  it("delete works with no statements and removes its numbers", async () => {
    const db = await freshDb();
    const id = await createAccount(db, savings);
    await deleteAccount(db, id);
    expect((await listAccounts(db)).map((a) => a.name)).not.toContain("BoA Savings");
    expect(await db.all("SELECT * FROM account_numbers")).toEqual([]);
  });

  it("delete refuses an account with statements", async () => {
    const db = await freshDb();
    await importFile(db, "a.pdf", statement([["2026-11-02", 650, "BLUE BOTTLE"]]));
    await expect(deleteAccount(db, 1)).rejects.toThrow(new AccountError("This account has statements. Hide it instead."));
  });

  it("counts statements and transactions per account", async () => {
    const db = await freshDb();
    await importFile(db, "a.pdf", statement([["2026-11-02", 650, "BLUE BOTTLE"], ["2026-11-03", 900, "UBER *TRIP"]]));
    const stats = await accountStats(db);
    expect(stats.get(1)).toEqual({ statements: 1, txns: 2 });
    expect(stats.get(3)).toEqual({ statements: 0, txns: 0 });
  });
});
