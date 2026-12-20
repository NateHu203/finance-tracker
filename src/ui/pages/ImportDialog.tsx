import { useShell } from "../shell/useShell";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, Plus, X } from "lucide-react";
import { isDeposit, matchAccount } from "@/core/accounts";
import { buildPreview, type ImportPreview } from "@/core/dedupe";
import { formatCents } from "@/core/money";
import { detectAndParse, UnsupportedFileError } from "@/core/parsers/detect";
import type { Account, ParsedStatement, StatementSource } from "@/core/types";
import { AccountDialog, KIND_LABEL } from "./AccountDialog";
import { commitImport } from "@/db/importer";
import { existingShas, existingTxns, listAccounts, listCategories, loadRules } from "@/db/repo";
import { useData, useQuery } from "../data";
import { sha256, storeStatementFile, type DroppedFile } from "../platform";
import { CardIcon } from "../shell/AppShell";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const shortDate = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1].slice(0, 3)} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;
const SHOWN_MERCHANTS = 4;

/** The month most of the statement's transactions fall in. */
function statementMonth(p: ParsedStatement): string {
  const counts = new Map<string, number>();
  for (const t of p.txns) counts.set(t.txnDate.slice(0, 7), (counts.get(t.txnDate.slice(0, 7)) ?? 0) + 1);
  const [m] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? [p.periodEnd.slice(0, 7)];
  return MONTHS[Number(m.slice(5, 7)) - 1];
}

type Step =
  | { kind: "reading" }
  | { kind: "error"; message: string }
  | { kind: "ask"; sha: string; parsed: ParsedStatement; candidates: Account[]; last4: string | null }
  | { kind: "ready"; sha: string; parsed: ParsedStatement; preview: ImportPreview; account: Account; addLast4: string | null };

const BANK: Record<StatementSource, string> = { boa_deposit: "Bank of America", boa_card: "Bank of America", robinhood_card: "Robinhood" };
const SHORT_BANK: Record<StatementSource, string> = { boa_deposit: "BoA", boa_card: "BoA", robinhood_card: "Robinhood" };

export function ImportDialog({ files, onClose }: { files: DroppedFile[]; onClose: () => void }) {
  const { db, changed } = useData();
  const navigate = useNavigate();
  const categories = useQuery(listCategories, []) ?? [];
  const [index, setIndex] = useState(0);
  const [step, setStep] = useState<Step>({ kind: "reading" });
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [same, setSame] = useState<Record<number, "new" | number>>({});
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<number | "new" | null>(null);
  const [adding, setAdding] = useState(false);
  const accounts = useQuery(listAccounts, []) ?? [];
  const file = files[index];

  /** The preview for a statement once its account is known. */
  const prepare = async (sha: string, parsed: ParsedStatement, account: Account, addLast4: string | null): Promise<Step> => {
    const preview = buildPreview({ parsed, account, sha256: sha, existingShas: await existingShas(db), existing: await existingTxns(db), rules: await loadRules(db) });
    return { kind: "ready", sha, parsed, preview, account, addLast4 };
  };
  const choose = async (id: number) => {
    if (step.kind !== "ask") return;
    const account = (await listAccounts(db)).find((a) => a.id === id)!;
    const add = step.last4 && !account.last4s.includes(step.last4) ? step.last4 : null;
    setStep(await prepare(step.sha, step.parsed, account, add));
  };

  useEffect(() => {
    let live = true;
    setStep({ kind: "reading" });
    setChoices({});
    setSame({});
    setShowAll(false);
    setPick(null);
    setAdding(false);
    (async () => {
      const sha = await sha256(file.bytes);
      const [prior] = await db.all<{ imported_at: string }>("SELECT imported_at FROM statements WHERE sha256 = ?", [sha]);
      if (prior) return { kind: "error", message: `This file was already imported on ${shortDate(prior.imported_at)}.` } as Step;
      const parsed = await detectAndParse(file.name, file.bytes);
      const accounts = await listAccounts(db);
      const match = matchAccount(parsed.account, accounts);
      if ("ask" in match) return { kind: "ask", sha, parsed, ...match.ask } as Step;
      return prepare(sha, parsed, accounts.find((a) => a.id === match.accountId)!, match.addLast4);
    })().then(
      (s) => live && setStep(s),
      (e) => live && setStep({ kind: "error", message: e instanceof UnsupportedFileError ? e.message : `Couldn't read ${file.name}: ${String(e?.message ?? e)}` }),
    );
    return () => {
      live = false;
    };
  }, [db, file]);

  const next = () => (index + 1 < files.length ? setIndex(index + 1) : onClose());

  const run = async (withChoices: boolean) => {
    if (step.kind !== "ready") return;
    setBusy(true);
    try {
      const storedPath = await storeStatementFile(file, step.sha);
      const { statementId } = await commitImport(db, {
        preview: step.preview,
        parsed: step.parsed,
        accountId: step.account.id,
        addLast4: step.addLast4,
        file: { name: file.name, sha256: step.sha, storedPath },
        merchantChoices: withChoices ? Object.fromEntries(Object.entries(choices).filter(([, c]) => c)) : {},
        uncertainChoices: same,
      });
      changed();
      navigate(withChoices ? "/overview" : `/transactions?statement=${statementId}&category=none`);
      next();
    } catch (e) {
      setStep({ kind: "error", message: `Couldn't import ${file.name}: ${String((e as Error)?.message ?? e)}` });
    } finally {
      setBusy(false);
    }
  };

  const ready = step.kind === "ready" ? step : null;
  const importCount = ready ? ready.preview.newTxns.length + ready.preview.uncertain.filter((u) => (same[u.parsed.ordinal] ?? "new") === "new").length : 0;
  // Nothing new, but the rows are already here: keep the file so it shows as a source and undo stays correct.
  const linksOnly = !!ready && importCount === 0 && (ready.preview.duplicates.length > 0 || ready.preview.uncertain.length > 0);
  const merchants = ready?.preview.newMerchants ?? [];
  const shown = showAll ? merchants : merchants.slice(0, SHOWN_MERCHANTS);
  const isCard = ready && !isDeposit(ready.account.kind);
  const ask = step.kind === "ask" ? step : null;
  const empty = !!ready && ready.parsed.txns.length === 0;
  const sheet = useShell() === "phone";

  return (
    <div className={`absolute inset-0 z-40 grid bg-black/20 backdrop-blur-[2px] ${sheet ? "items-end" : "place-items-center"}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-title"
        data-sheet={sheet || undefined}
        className={`overflow-y-auto bg-white text-sm text-sheet-ink shadow-[0_0_0_.5px_rgba(0,0,0,.08),0_30px_60px_-20px_rgba(0,0,0,.22)] ${
          sheet
            ? "max-h-[92%] w-full rounded-t-xl px-5 pt-5 pb-7 animate-[sheet-up_.3s_var(--ease)]"
            : "max-h-[86%] w-[560px] rounded-xl px-7 pt-6 pb-5 animate-[drawer-in_.25s_var(--ease)]"
        }`}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 id="import-title" className="text-xl font-bold tracking-[-.01em] text-sheet-hi">
              {ready ? `Import ${statementMonth(ready.parsed)} statement` : ask ? `Import ${statementMonth(ask.parsed)} statement` : step.kind === "error" ? "Can't import this file" : "Reading statement…"}
            </h1>
            <p className="mt-1.5 flex items-center gap-2 truncate text-[13px] text-sheet-muted">
              {ready && <CardIcon color={ready.account.color} />}
              {ready ? `${ready.account.name} · ` : ""}
              {file.name}
              {files.length > 1 && <span className="text-sheet-faint">· file {index + 1} of {files.length}</span>}
            </p>
          </div>
          <button aria-label="Close" onClick={onClose} className="p-1 text-sheet-muted hover:text-sheet-ink">
            <X size={16} aria-hidden />
          </button>
        </div>

        {step.kind === "error" && (
          <>
            <p role="alert" className="mt-5 text-sheet-ink">{step.message}</p>
            <div className="mt-6 flex justify-end">
              <button onClick={next} className="rounded-md bg-[#1B1C1F] px-4 py-2 text-[13px] font-bold text-sheet">
                {index + 1 < files.length ? "Next file" : "Close"}
              </button>
            </div>
          </>
        )}

        {ask && (
          <>
            <p className="mt-5 text-sheet-ink">
              {ask.last4
                ? `This ${BANK[ask.parsed.account.source]} statement is for an account ending in ${ask.last4}, which none of your accounts uses yet.`
                : `Which account is this ${BANK[ask.parsed.account.source]} statement for?`}
            </p>
            <div role="radiogroup" aria-label="Account" className="mt-4 flex flex-col gap-1.5">
              {[...ask.candidates.map((a) => ({ id: a.id as number | "new", a })), { id: "new" as const, a: null }].map(({ id, a }) => (
                <button
                  key={id}
                  role="radio"
                  aria-checked={pick === id}
                  onClick={() => setPick(id)}
                  className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-left shadow-[inset_0_0_0_1px_var(--line)] transition-colors duration-150 ${pick === id ? "shadow-[inset_0_0_0_1.5px_#3B5BDB]" : "hover:bg-black/[.025]"}`}
                >
                  {a ? <CardIcon color={a.color} /> : <Plus size={14} strokeWidth={2} aria-hidden className="mx-[3px] text-sheet-muted" />}
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{a ? a.name : ask.last4 ? `New account ending in ${ask.last4}…` : "New account…"}</span>
                    {a && (
                      <span className="block text-xs text-sheet-muted">
                        {KIND_LABEL[a.kind]}
                        {a.last4s.length > 0 && ` ••${a.last4s.join(", ••")}`}
                        {ask.last4 && !a.last4s.includes(ask.last4) && <span className="text-[#3B5BDB]"> · Add {ask.last4} to this account</span>}
                      </span>
                    )}
                  </span>
                </button>
              ))}
            </div>
            <div className="mt-6 flex justify-end">
              <button
                disabled={pick === null}
                onClick={() => (pick === "new" ? setAdding(true) : pick !== null && void choose(pick))}
                className="rounded-md bg-[#1B1C1F] px-4 py-2 text-[13px] font-bold text-sheet transition-transform duration-200 active:scale-[.97] disabled:opacity-50"
              >
                Continue
              </button>
            </div>
          </>
        )}

        {ready && (
          <>
            {empty && <p className="mt-5 text-[13px] text-sheet-muted">No transactions in this statement.</p>}
            <div className="mt-5 grid grid-cols-3 gap-px overflow-hidden rounded-lg bg-line">
              {[
                [importCount, "New transactions", true],
                [ready.preview.duplicates.length, "Already imported", false],
                [ready.preview.excludedCount, isCard ? "Payments excluded" : "Income and transfers, not spending", false],
              ].map(([n, label, ink]) => (
                <div key={label as string} className="bg-white py-3 pr-3 first:pl-0 [&:not(:first-child)]:pl-4">
                  <b className={`num block text-2xl font-medium ${ink ? "text-sheet-hi" : "text-sheet-muted"}`}>{n as number}</b>
                  <span className="text-xs text-sheet-muted">{label as string}</span>
                </div>
              ))}
            </div>

            {ready.preview.uncertain.length > 0 && (
              <>
                <h2 className="mt-6 font-bold">{ready.preview.uncertain.length} possible {ready.preview.uncertain.length === 1 ? "duplicate" : "duplicates"}</h2>
                <p className="mt-1 text-[13px] text-sheet-muted">Same date and amount as a transaction you already have, with different text.</p>
                {ready.preview.uncertain.map((u) => {
                  const choice = same[u.parsed.ordinal] ?? "new";
                  return (
                    <div key={u.parsed.ordinal} className="mt-2 grid grid-cols-[1fr_auto_auto] items-center gap-3 border-b border-line py-2">
                      <span className="truncate font-mono text-xs">{u.parsed.rawDesc}</span>
                      <span className="num text-[13px] text-sheet-muted">{formatCents(u.parsed.amountCents)}</span>
                      <span role="radiogroup" aria-label={`${u.parsed.rawDesc}: same or new`} className="flex text-xs">
                        {([["Same as existing", u.candidates[0]], ["New", "new"]] as const).map(([label, value]) => (
                          <button
                            key={label}
                            role="radio"
                            aria-checked={choice === value}
                            onClick={() => setSame((s) => ({ ...s, [u.parsed.ordinal]: value }))}
                            className={`rounded-md px-2.5 py-1 ${choice === value ? "bg-[#FFFFFF] text-ink" : "text-sheet-muted hover:text-sheet-ink"}`}
                          >
                            {label}
                          </button>
                        ))}
                      </span>
                    </div>
                  );
                })}
              </>
            )}

            {merchants.length > 0 && (
              <>
                <h2 className="mt-6 font-bold">
                  {merchants.length} new {merchants.length === 1 ? "merchant" : "merchants"}
                </h2>
                <p className="mt-1 text-[13px] text-sheet-muted">Pick a category once and it's remembered next time.</p>
                {shown.map((m) => (
                  <div key={m.merchant} className="grid grid-cols-[1fr_auto_150px] items-center gap-3 border-b border-line py-2">
                    <span className="truncate font-mono text-xs">{m.rawDesc}</span>
                    <span className="num text-[13px] text-sheet-muted">{formatCents(m.amountCents)}</span>
                    <span className="relative">
                      <select
                        aria-label={`Category for ${m.merchant}`}
                        value={choices[m.merchant] ?? ""}
                        onChange={(e) => setChoices((c) => ({ ...c, [m.merchant]: e.target.value }))}
                        className="h-8 w-full appearance-none rounded-md bg-[#F1F0EE] pr-7 pl-2.5 text-[13px] text-sheet-ink outline-none focus-visible:shadow-[inset_0_0_0_1px_#3B5BDB]"
                      >
                        <option value="">Choose</option>
                        {categories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
                      </select>
                      <ChevronDown size={13} aria-hidden className="pointer-events-none absolute top-2.5 right-2 text-sheet-muted" />
                    </span>
                  </div>
                ))}
                {!showAll && merchants.length > SHOWN_MERCHANTS && (
                  <button onClick={() => setShowAll(true)} className="mt-2 text-[13px] text-sheet-muted hover:text-sheet-ink">
                    Show {merchants.length - SHOWN_MERCHANTS} more
                  </button>
                )}
              </>
            )}

            <div className="mt-7 flex items-center justify-end gap-5">
              {merchants.length > 0 && (
                <button disabled={busy} onClick={() => run(false)} className="text-[13px] text-sheet-muted hover:text-sheet-ink disabled:opacity-50">
                  Skip for now
                </button>
              )}
              <button
                disabled={busy || (importCount === 0 && !linksOnly && !empty)}
                onClick={() => run(true)}
                className="rounded-md bg-[#1B1C1F] px-4 py-2 text-[13px] font-bold text-sheet transition-transform duration-200 active:scale-[.97] disabled:opacity-50"
              >
                {importCount > 0 ? `Import ${importCount}` : linksOnly ? "Add as another source" : empty ? "Import statement" : "Nothing new to import"}
              </button>
            </div>
          </>
        )}
      </section>
      {adding && ask && (
        <AccountDialog
          draft={{
            name: [SHORT_BANK[ask.parsed.account.source], KIND_LABEL[ask.parsed.account.kind], ask.last4].filter(Boolean).join(" "),
            kind: ask.parsed.account.kind,
            source: ask.parsed.account.source,
            last4s: ask.last4 ? [ask.last4] : [],
          }}
          lockSource
          usedColors={accounts.map((a) => a.color)}
          onClose={() => setAdding(false)}
          onSaved={(id) => {
            setAdding(false);
            void choose(id);
          }}
        />
      )}
    </div>
  );
}
