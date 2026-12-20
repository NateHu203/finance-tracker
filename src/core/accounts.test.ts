import { matchAccount } from "./accounts";
import type { Account, StatementAccount } from "./types";

let nextId = 1;
const acct = (o: Partial<Account>): Account => ({
  id: nextId++, name: `Account ${nextId}`, kind: "checking", source: "boa_deposit", color: "red", hidden: false, sort: 10, last4s: [], ...o,
});
const stmt = (o: Partial<StatementAccount>): StatementAccount => ({ source: "boa_deposit", last4: "2222", kind: "checking", ...o });

describe("matchAccount", () => {
  it("same source and last 4 wins", () => {
    const a = acct({ last4s: ["1111"] });
    const b = acct({ last4s: ["2222"] });
    expect(matchAccount(stmt({}), [a, b])).toEqual({ accountId: b.id, addLast4: null });
  });

  it("adopts the last 4 onto the one same-type account without numbers", () => {
    const checking = acct({});
    const savings = acct({ kind: "savings", last4s: ["9063"] });
    expect(matchAccount(stmt({}), [checking, savings])).toEqual({ accountId: checking.id, addLast4: "2222" });
  });

  it("savings statement goes to the savings account", () => {
    const checking = acct({});
    const savings = acct({ kind: "savings", last4s: ["9063"] });
    expect(matchAccount(stmt({ kind: "savings", last4: "9063" }), [checking, savings])).toEqual({ accountId: savings.id, addLast4: null });
  });

  it("a CSV with no last 4 goes to the single checking account even when savings exists", () => {
    const checking = acct({ last4s: ["2222"] });
    const savings = acct({ kind: "savings", last4s: ["9063"] });
    expect(matchAccount(stmt({ last4: null }), [checking, savings])).toEqual({ accountId: checking.id, addLast4: null });
  });

  it("no checking account: a CSV asks without a number", () => {
    const savings = acct({ kind: "savings", last4s: ["9063"] });
    expect(matchAccount(stmt({ last4: null }), [savings])).toEqual({ ask: { candidates: [savings], last4: null } });
  });

  it("two candidates with no numbers: ask", () => {
    const a = acct({});
    const b = acct({});
    expect(matchAccount(stmt({}), [a, b])).toEqual({ ask: { candidates: [a, b], last4: "2222" } });
  });

  it("an unknown last 4 when every same-type account already has numbers: ask", () => {
    const checking = acct({ last4s: ["1111"] });
    const savings = acct({ kind: "savings", last4s: ["9063"] });
    const card = acct({ source: "boa_card", kind: "credit_card", last4s: ["3333"] });
    expect(matchAccount(stmt({ last4: "4410" }), [checking, savings, card])).toEqual({ ask: { candidates: [checking, savings], last4: "4410" } });
  });

  it("hidden accounts still match", () => {
    const old = acct({ hidden: true, last4s: ["2222"] });
    expect(matchAccount(stmt({}), [acct({}), old])).toEqual({ accountId: old.id, addLast4: null });
  });

  it("never files into an account with a different source", () => {
    const card = acct({ source: "boa_card", kind: "credit_card", last4s: ["2222"] });
    expect(matchAccount(stmt({}), [card])).toEqual({ ask: { candidates: [], last4: "2222" } });
  });
});
