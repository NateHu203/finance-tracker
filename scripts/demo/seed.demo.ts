/**
 * Builds a demo database through the real import pipeline (parse → preview → commit).
 * Run:  npm run demo:seed   then   npm run demo
 * Writes only to FINANCE_DEMO_DB (default .superpowers/demo.db), never the app's own data.
 */
import { buildPreview } from "@/core/dedupe";
import type { ParsedStatement, ParsedTxn } from "@/core/types";
import { migrate } from "@/db/db";
import { commitImport } from "@/db/importer";
import { existingShas, existingTxns, loadRules } from "@/db/repo";
import { openTestDb } from "@/db/sqliteTest";
import { makePdf, type PdfText } from "@/test/makePdf";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const FILE = process.env.FINANCE_DEMO_DB ?? ".superpowers/demo.db";
/** Made-up "original" files for the statement preview; the dev server serves them at /demo/. */
const FILES = path.join(path.dirname(FILE), "demo-files");

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
const cents = (lo: number, hi: number) => Math.round((lo + rand() * (hi - lo)) * 100);
const pad = (n: number) => String(n).padStart(2, "0");

const CARD: Array<[string, number, number, number]> = [
  // description, min $, max $, weight
  ["SWEETGREEN OAKLAND CA", 13, 19, 5], ["BLUE BOTTLE #42 OAKLAND CA", 5, 9, 6], ["UBER *TRIP HELP.UBER.COM CA", 9, 34, 5],
  ["UBER EATS PENDING", 22, 48, 3], ["TRADER JOE'S #552 OAKLAND CA", 28, 74, 3], ["AMZN Mktp US*2K4LL0ZX1", 12, 90, 4],
  ["TARGET 00012", 18, 70, 2], ["SQ *HAPPY LEMON", 6, 9, 3], ["TST* LOCAL RAMEN", 18, 32, 2], ["WHOLEFDS MKT 10234", 25, 80, 2],
  ["CHIPOTLE 1882", 11, 16, 2], ["LYFT *RIDE SAT 4PM", 11, 28, 1], ["CVS/PHARMACY #3321", 8, 30, 1], ["SQ *COFFEE MANUFACTORY", 5, 8, 2],
];
const SUBS: Array<[string, number, number]> = [["SPOTIFY USA", 1199, 3], ["NETFLIX.COM", 1549, 9], ["APPLE.COM/BILL", 299, 14], ["CLAUDE.AI SUBSCRIPTION", 2000, 18]];
const weighted = CARD.flatMap((c) => Array(c[3]).fill(c));

function cardMonth(y: number, m: number, lastDay: number, ordStart = 0): ParsedTxn[] {
  const out: ParsedTxn[] = [];
  let ord = ordStart;
  const push = (d: number, amountCents: number, rawDesc: string) =>
    out.push({ txnDate: `${y}-${pad(m)}-${pad(d)}`, amountCents, rawDesc, page: 1 + Math.floor(out.length / 22), line: 8 + (out.length % 22), ordinal: ord++ });
  for (let d = 1; d <= lastDay; d++) {
    const n = rand() < 0.15 ? 0 : 1 + Math.floor(rand() * 2.4);
    for (let i = 0; i < n; i++) {
      const [desc, lo, hi] = pick(weighted) as [string, number, number];
      push(d, cents(lo, hi), desc);
    }
    for (const [desc, amt, day] of SUBS) if (day === d) push(d, amt, desc);
  }
  if (lastDay >= 18) push(18, -cents(18, 40), "AMZN Mktp US*RETURN");
  if (lastDay >= 25) push(25, -cents(1800, 2600), "PAYMENT THANK YOU");
  return out;
}

const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const statement = (txns: ParsedTxn[], accountName: ParsedStatement["accountName"]): ParsedStatement => {
  const dates = txns.map((t) => t.txnDate).sort();
  return { accountName, periodStart: dates[0], periodEnd: dates[dates.length - 1], txns };
};

const usd = (c: number) => (c < 0 ? `-$${(-c / 100).toFixed(2)}` : `$${(c / 100).toFixed(2)}`);

/** A fake original whose page and line numbers match what the transactions say. */
function writeOriginal(name: string, parsed: ParsedStatement) {
  if (name.endsWith(".csv")) {
    const lines = ["Demo Bank export", `Account,${parsed.accountName}`, `Period,${parsed.periodStart} to ${parsed.periodEnd}`, "", "Date,Description,Amount"];
    for (const t of parsed.txns) lines[t.line! - 1] = `${t.txnDate},"${t.rawDesc}",${(t.amountCents / 100).toFixed(2)}`;
    return writeFileSync(path.join(FILES, name), Array.from(lines, (l) => l ?? "").join("\n") + "\n");
  }
  const pages: PdfText[][] = [];
  const header = (p: number): PdfText[] => [
    [56, 740, parsed.accountName], [56, 722, "Demo statement - not a real document"], [56, 704, `Statement period ${parsed.periodStart} to ${parsed.periodEnd}`],
    [56, 686, `Page ${p}`], [56, 668, "Account ending 0000"], [56, 650, "Transactions"], [56, 632, "Date"],
  ];
  for (const t of parsed.txns) {
    const p = t.page!;
    pages[p - 1] ??= header(p);
    const y = 632 - (t.line! - 7) * 20;
    pages[p - 1].push([56, y, t.txnDate], [140, y, t.rawDesc], [480, y, usd(t.amountCents)]);
  }
  writeFileSync(path.join(FILES, name), makePdf(pages));
}

it("seeds the demo database", async () => {
  rmSync(FILE, { force: true });
  const db = openTestDb(FILE);
  await migrate(db);
  const files: Array<[string, ParsedStatement]> = [
    ["statement_2026-09.pdf", statement(cardMonth(2026, 9, 30), "Robinhood Gold")],
    ["statement_2026-10.pdf", statement(cardMonth(2026, 10, 31), "Robinhood Gold")],
    ["statement_2026-11.pdf", statement(cardMonth(2026, 11, 30), "Robinhood Gold")],
    ["statement_2026-12.csv", statement(cardMonth(2026, 12, 10), "Robinhood Gold")],
    ["stmt_boa_2026-11.csv", statement([
      { txnDate: "2026-11-03", amountCents: -412500, rawDesc: "ACME CORP DES:PAYROLL", page: null, line: 9, ordinal: 0 },
      { txnDate: "2026-11-09", amountCents: 15000, rawDesc: "Zelle payment to ALEX R", page: null, line: 10, ordinal: 1 },
      { txnDate: "2026-11-12", amountCents: 6000, rawDesc: "BKOFAMERICA ATM WITHDRWL", page: null, line: 11, ordinal: 2 },
      { txnDate: "2026-11-25", amountCents: 210000, rawDesc: "ROBINHOOD CARD PAYMENT DES:PAYMENT", page: null, line: 12, ordinal: 3 },
    ], "BoA Checking")],
  ];
  mkdirSync(FILES, { recursive: true });
  for (const [name, parsed] of files) {
    writeOriginal(name, parsed);
    const preview = buildPreview({ parsed, sha256: name, existingShas: await existingShas(db), existing: await existingTxns(db), rules: await loadRules(db) });
    const merchantChoices: Record<string, string> = {};
    for (const nm of preview.newMerchants) if (nm.merchant !== "Happy Lemon" || name !== "statement_2026-12.csv") merchantChoices[nm.merchant] = nm.merchant.includes("Ramen") || nm.merchant.includes("Lemon") || nm.merchant.includes("Coffee") ? "Dining" : "Other";
    await commitImport(db, { preview, parsed, file: { name, sha256: name, storedPath: `/demo/${name}` }, merchantChoices, uncertainChoices: {} });
  }
  // One new merchant left for the user to categorize.
  await commitImport(db, {
    preview: buildPreview({
      parsed: statement([{ txnDate: "2026-12-10", amountCents: 1840, rawDesc: "SQ *MATCHA CAFE MAIKO", page: 1, line: 30, ordinal: 0 }], "Robinhood Gold"),
      sha256: "late", existingShas: new Set(), existing: await existingTxns(db), rules: await loadRules(db),
    }),
    parsed: statement([{ txnDate: "2026-12-10", amountCents: 1840, rawDesc: "SQ *MATCHA CAFE MAIKO", page: 1, line: 30, ordinal: 0 }], "Robinhood Gold"),
    file: { name: "statement_2026-12b.csv", sha256: "late", storedPath: "/demo/late.csv" }, merchantChoices: {}, uncertainChoices: {},
  });
  const [{ n }] = await db.all<{ n: number }>("SELECT count(*) n FROM txns");
  expect(n).toBeGreaterThan(150);
});
