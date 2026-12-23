import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Check, Search, Users } from "lucide-react";
import { formatCents } from "@/core/money";
import { createPerson, listAccounts, listCategories, listPeople, listStatements, listTxns, type TxnFilter, type TxnRow } from "@/db/repo";
import { myShareCents, splitTotals } from "@/core/split";
import { CardIcon } from "../shell/AppShell";
import { CategoryChip } from "../CategoryChip";
import { CategoryPicker } from "../CategoryPicker";
import { PersonPicker } from "../PersonPicker";
import { setCategoryMany, setSplit } from "@/db/importer";
import { createCategory } from "@/db/repo";
import { useData, useQuery } from "../data";
import { TxnDetail } from "./TxnDetail";

const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = (m: string) => `${MONTH_LONG[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const dayHeader = (iso: string, today: string) =>
  `${iso === today ? "Today, " : ""}${MONTH_LONG[Number(iso.slice(5, 7)) - 1].slice(0, 3)} ${Number(iso.slice(8, 10))}`;
const money = (c: number) => (c < 0 ? `+${formatCents(-c)}` : formatCents(c));
const mine = (r: TxnRow) => myShareCents(r.amountCents, r.splitWays);
/** Spending of these rows: my share of split ones. */
const spent = (rows: TxnRow[]) => rows.filter((r) => !r.excluded).reduce((a, r) => a + mine(r), 0);

function FilterSelect({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: React.ReactNode }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-9 max-w-[180px] rounded-md bg-white px-2.5 text-[13px] text-sheet-ink shadow-[inset_0_0_0_1px_#E3E2DF] outline-none focus-visible:shadow-[inset_0_0_0_1px_#3B5BDB]"
    >
      {children}
    </select>
  );
}

const PERSON_COLORS = ["#3B5BDB", "#0E7C86", "#7048E8"];
const initials = (name: string) => name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

function Stat({ label, value, className = "", style, children }: { label: string; value: string; className?: string; style?: React.CSSProperties; children?: React.ReactNode }) {
  return (
    <div role="group" aria-label={label.split(" ")[0]}>
      <div className="text-xs whitespace-nowrap text-sheet-muted">{label}</div>
      <div className={`num mt-1 text-[17px] leading-none font-medium tracking-[-.02em] whitespace-nowrap ${className}`} style={style}>
        {value}
      </div>
      {children}
    </div>
  );
}

const canCategorize = (r: TxnRow) => !r.excluded && r.kind !== "income";

export function Transactions() {
  const { db, today, changed } = useData();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "txn") next.delete("txn");
    setParams(next, { replace: true });
  };

  const filter: TxnFilter = {
    q,
    month: params.get("month") ?? undefined,
    categoryId: params.get("category") === "none" ? "none" : Number(params.get("category")) || undefined,
    accountId: Number(params.get("account")) || undefined,
    statementId: Number(params.get("statement")) || undefined,
  };
  const rows = useQuery((db) => listTxns(db, filter), [JSON.stringify(filter)]);
  const accounts = useQuery(listAccounts, []);
  const categories = useQuery(listCategories, []);
  const statements = useQuery(listStatements, []);
  const months = useQuery(async (db) => (await db.all<{ m: string }>("SELECT DISTINCT substr(txn_date,1,7) m FROM txns ORDER BY m DESC")).map((r) => r.m), []);
  const openId = Number(params.get("txn")) || null;

  const groups = useMemo(() => {
    const out: Array<{ day: string; rows: TxnRow[] }> = [];
    for (const r of rows ?? []) {
      if (out[out.length - 1]?.day !== r.txnDate) out.push({ day: r.txnDate, rows: [] });
      out[out.length - 1].rows.push(r);
    }
    return out;
  }, [rows]);

  // Several rows at once: tick, shift-tick for a range, then one category for all of them.
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [anchor, setAnchor] = useState<number | null>(null);
  const [picking, setPicking] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const people = useQuery(listPeople, []);
  const pickable = useMemo(() => (rows ?? []).filter(canCategorize), [rows]);
  useEffect(() => {
    // Keep only rows still in view after the filters change.
    setSelected((s) => new Set(pickable.filter((r) => s.has(r.id)).map((r) => r.id)));
  }, [pickable]);
  const clear = () => {
    setSelected(new Set());
    setAnchor(null);
    setPicking(false);
    setSplitting(false);
  };
  const toggle = (id: number, range: boolean) => {
    setSelected((s) => {
      const next = new Set(s);
      const ids = pickable.map((r) => r.id);
      if (range && anchor !== null && ids.includes(anchor)) {
        const [a, b] = [ids.indexOf(anchor), ids.indexOf(id)].sort((x, y) => x - y);
        ids.slice(a, b + 1).forEach((x) => next.add(x));
      } else if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setAnchor(id);
  };
  const applyMany = async (categoryId: number, always: boolean) => {
    await setCategoryMany(db, [...selected], categoryId, always);
    clear();
    changed();
  };
  const applySplit = async (split: { personId: number | null } | null) => {
    await setSplit(db, [...selected], split);
    clear();
    changed();
  };
  const selecting = selected.size > 0;
  const chosen = pickable.filter((r) => selected.has(r.id));

  const excludedCount = rows?.filter((r) => r.excluded && r.kind !== "income").length ?? 0;
  const incomeCents = rows?.filter((r) => r.kind === "income").reduce((a, r) => a - r.amountCents, 0) ?? 0;
  const net = incomeCents - (rows ? spent(rows) : 0);
  const splitPeople = splitTotals(rows ?? []);
  const splitCents = splitPeople.reduce((a, p) => a + p.theirCents, 0);

  return (
    <div className="relative flex h-full min-h-0">
      {/* Its own container: with the detail panel open the list can be narrow even when the window is not. */}
      <div className="@container flex min-w-0 flex-1 flex-col">
        <div data-tauri-drag-region className="flex shrink-0 flex-wrap items-center gap-2 px-7 pt-5 @max-[560px]:px-4">
          <label className="relative flex min-w-[180px] flex-1 items-center">
            <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 text-sheet-faint" />
            <input
              aria-label="Search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search merchants, amounts…"
              className="h-9 w-full rounded-md bg-white pr-2.5 pl-8 text-[13px] text-sheet-ink shadow-[inset_0_0_0_1px_#E3E2DF] outline-none placeholder:text-sheet-faint focus-visible:shadow-[inset_0_0_0_1px_#3B5BDB]"
            />
          </label>
          <FilterSelect label="Month" value={params.get("month") ?? ""} onChange={(v) => set("month", v)}>
            <option value="">All months</option>
            {months?.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
          </FilterSelect>
          <FilterSelect label="Category" value={params.get("category") ?? ""} onChange={(v) => set("category", v)}>
            <option value="">All categories</option>
            {categories?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            <option value="none">Uncategorized</option>
          </FilterSelect>
          <FilterSelect label="Account" value={params.get("account") ?? ""} onChange={(v) => set("account", v)}>
            <option value="">All accounts</option>
            {accounts?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </FilterSelect>
          <FilterSelect label="Statement" value={params.get("statement") ?? ""} onChange={(v) => set("statement", v)}>
            <option value="">All statements</option>
            {statements?.map((s) => <option key={s.id} value={s.id}>{s.fileName}</option>)}
          </FilterSelect>
        </div>

        <div className="mx-[38px] mt-5 @max-[560px]:mx-[26px] mb-1.5 flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
          <div className="flex flex-wrap items-start gap-x-10 gap-y-4">
            <div>
              <h1 className="num pt-[9px] text-[30px] leading-none font-medium tracking-[-.03em] whitespace-nowrap text-sheet-hi">{rows ? formatCents(spent(rows)) : ""}</h1>
              <div className="mt-2 text-[13px] whitespace-nowrap text-sheet-muted">
                {rows ? `${rows.length} transaction${rows.length === 1 ? "" : "s"}${excludedCount ? `, ${excludedCount} excluded` : ""}` : ""}
              </div>
            </div>
            <div className="flex items-start gap-8">
              {rows && incomeCents > 0 && (
                <>
                  <Stat label="Income" value={formatCents(incomeCents)} className="text-income" />
                  <Stat label="Net" value={`${net >= 0 ? "+" : "−"}${formatCents(Math.abs(net))}`} style={{ color: net >= 0 ? "var(--under)" : "var(--over)" }} />
                </>
              )}
              {splitPeople.length > 0 && (
                <Stat label="Split · their part" value={formatCents(splitCents)} className="text-[#3B5BDB]">
                  {splitPeople.some((p) => p.name) && (
                    <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-sheet-muted">
                      {splitPeople.slice(0, splitPeople.length > 3 ? 2 : 3).map((p, i) => (
                        <li key={p.name ?? ""} className="flex items-center gap-1.5 whitespace-nowrap">
                          <span aria-hidden className="grid size-4 place-items-center rounded-full text-[8px] font-bold text-white" style={{ background: p.name ? PERSON_COLORS[i % PERSON_COLORS.length] : "#8A8B90" }}>
                            {p.name ? initials(p.name) : "?"}
                          </span>
                          <span>{p.name ?? "No one named"}</span>
                          <span className="num font-medium text-sheet-ink">{formatCents(p.theirCents)}</span>
                        </li>
                      ))}
                      {splitPeople.length > 3 && <li className="whitespace-nowrap">and {splitPeople.length - 2} more</li>}
                    </ul>
                  )}
                </Stat>
              )}
            </div>
          </div>
          {selecting ? (
            <div className="relative flex items-center gap-4 text-[13px]">
              <span className="text-sheet-ink">{selected.size} selected</span>
              {selected.size < pickable.length && (
                <button onClick={() => setSelected(new Set(pickable.map((r) => r.id)))} className="text-sheet-muted hover:text-sheet-ink">
                  Select all {pickable.length}
                </button>
              )}
              <button aria-label="Clear selection" onClick={clear} className="text-sheet-muted hover:text-sheet-ink">
                Clear
              </button>
              <button
                aria-expanded={splitting}
                onClick={() => {
                  setPicking(false);
                  setSplitting((p) => !p);
                }}
                className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-bold text-sheet-ink shadow-[inset_0_0_0_1px_#C9C8C4] transition-colors duration-150 hover:bg-black/[.05]"
              >
                <Users size={14} strokeWidth={2} aria-hidden />
                Split {selected.size}
              </button>
              <button
                aria-expanded={picking}
                onClick={() => {
                  setSplitting(false);
                  setPicking((p) => !p);
                }}
                className="rounded-md bg-[#1B1C1F] px-3 py-1.5 font-bold text-sheet transition-transform duration-200 active:scale-[.97]"
              >
                Categorize {selected.size}
              </button>
              {splitting && (
                <PersonPicker
                  label="Split each one in half with"
                  people={people ?? []}
                  current={null}
                  noneLabel="No one in particular"
                  onClose={() => setSplitting(false)}
                  onPick={(personId) => applySplit({ personId })}
                  onCreate={async (name) => applySplit({ personId: await createPerson(db, name) })}
                  footer={
                    <>
                      <span className="text-xs leading-snug text-sheet-muted">
                        You pay <b className="num text-sheet-ink">{formatCents(chosen.reduce((a, r) => a + myShareCents(r.amountCents, 2), 0))}</b> of{" "}
                        {formatCents(chosen.reduce((a, r) => a + r.amountCents, 0))}
                      </span>
                      {chosen.some((r) => r.splitWays > 1) && (
                        <button onClick={() => applySplit(null)} className="text-xs text-sheet-muted hover:text-sheet-ink">
                          Unsplit
                        </button>
                      )}
                    </>
                  }
                />
              )}
              {picking && (
                <CategoryPicker
                  merchantKey={`these ${new Set(pickable.filter((r) => selected.has(r.id)).map((r) => r.merchant)).size === 1 ? "transactions' merchant" : "merchants"}`}
                  current={null}
                  categories={categories ?? []}
                  onClose={() => setPicking(false)}
                  onPick={applyMany}
                  onCreate={async (name, always) => applyMany(await createCategory(db, name), always)}
                />
              )}
            </div>
          ) : null}
        </div>
        <h2 className="sr-only">Transactions</h2>

        <ul aria-label="Transactions" className="min-h-0 flex-1 overflow-y-auto px-7 pb-8 @max-[560px]:px-4">
          {groups.map((g) => (
            <li key={g.day}>
              <div className="mt-3.5 mb-0.5 flex items-center justify-between rounded-md bg-[#F7F6F4] px-2.5 py-2 text-[13px] font-bold text-sheet-ink">
                <span>{dayHeader(g.day, today)}</span>
                <span className="num">{formatCents(spent(g.rows))}</span>
              </div>
              <ul>
                {g.rows.map((r) => {
                  const on = selected.has(r.id);
                  return (
                  <li
                    key={r.id}
                    className={`group grid h-[46px] rounded-md grid-cols-[28px_minmax(0,1fr)_auto_24px_96px] items-center gap-3 @max-[560px]:h-auto @max-[560px]:grid-cols-[28px_minmax(0,1fr)_auto] @max-[560px]:gap-y-1 @max-[560px]:py-2 border-b border-[#EFEEEB] px-2.5 text-sm transition-colors duration-150 hover:bg-black/[.03] ${on ? "bg-[#EEF1FB]" : openId === r.id ? "bg-black/[.03]" : ""}`}
                  >
                    {canCategorize(r) ? (
                      <label className="relative grid size-7 cursor-pointer place-items-center @max-[560px]:row-span-2">
                        <input
                          type="checkbox"
                          aria-label={`Select ${r.merchant}`}
                          checked={on}
                          onChange={() => {}}
                          onClick={(e) => toggle(r.id, e.shiftKey)}
                          className="peer absolute inset-0 cursor-pointer opacity-0"
                        />
                        <span
                          aria-hidden
                          className={`grid size-7 place-items-center rounded-full text-[11px] font-bold transition-colors duration-150 peer-focus-visible:outline-2 peer-focus-visible:outline-[#3B5BDB] ${
                            on ? "bg-[#3B5BDB] text-white" : selecting ? "bg-white text-transparent shadow-[inset_0_0_0_1.5px_#C9C8C4]" : "bg-[#F1F0EE] text-[#5F6166] group-hover:bg-white group-hover:text-transparent group-hover:shadow-[inset_0_0_0_1.5px_#C9C8C4]"
                          }`}
                        >
                          {on ? <Check size={14} strokeWidth={3} /> : r.merchant.charAt(0)}
                        </span>
                      </label>
                    ) : (
                      <span aria-hidden className="grid size-7 place-items-center rounded-full bg-[#F1F0EE] text-[11px] font-bold text-[#5F6166] @max-[560px]:row-span-2">
                        {r.merchant.charAt(0)}
                      </span>
                    )}
                    <Link
                      to={`?${(() => { const n = new URLSearchParams(params); n.set("txn", String(r.id)); return n.toString(); })()}`}
                      className={`truncate font-medium @max-[560px]:col-start-2 ${r.excluded && r.kind !== "income" ? "text-sheet-faint" : "text-sheet-ink"}`}
                    >
                      {r.merchant}
                      <span className="sr-only">, {money(r.amountCents)}</span>
                      {r.splitWays > 1 && (
                        <span title={r.personName ? `Split with ${r.personName}` : "Split evenly"} className="ml-2 inline-flex items-center gap-1 rounded-full bg-[#EEF1FB] py-px pr-2 pl-1.5 align-[1px] text-[11.5px] font-medium text-[#3B5BDB]">
                          <Users size={11} strokeWidth={2} aria-hidden />
                          {r.personName ?? "Split"}
                        </span>
                      )}
                    </Link>
                    {/* Wide: two grid cells. Narrow: one line under the merchant. */}
                    <span className="contents @max-[560px]:col-start-2 @max-[560px]:row-start-2 @max-[560px]:flex @max-[560px]:min-w-0 @max-[560px]:items-center @max-[560px]:gap-2 @max-[560px]:[&_[role=dialog]]:right-auto @max-[560px]:[&_[role=dialog]]:left-0">
                      <span className="flex min-w-0 justify-end">
                        <CategoryChip txn={r} />
                      </span>
                      <span title={r.accountName}>
                        <CardIcon color={r.accountColor} />
                      </span>
                    </span>
                    {r.splitWays > 1 ? (
                      <span className={`text-right leading-[1.15] @max-[560px]:col-start-3 @max-[560px]:row-span-2 @max-[560px]:row-start-1 ${r.excluded ? "text-sheet-faint line-through" : ""}`}>
                        <span className={`num block ${r.excluded ? "" : "font-bold text-sheet-ink"}`}>{money(mine(r))}</span>
                        <span className="num block text-[11px] text-sheet-faint">of {money(r.amountCents)}</span>
                      </span>
                    ) : (
                      <span className={`num text-right @max-[560px]:col-start-3 @max-[560px]:row-span-2 @max-[560px]:row-start-1 ${r.kind === "income" ? "font-bold text-income" : r.excluded ? "text-sheet-faint line-through" : "font-bold text-sheet-ink"}`}>{money(r.amountCents)}</span>
                    )}
                  </li>
                  );
                })}
              </ul>
            </li>
          ))}
          {rows && rows.length === 0 && <li className="px-2.5 py-10 text-sm text-sheet-muted">No transactions match these filters.</li>}
        </ul>
      </div>
      {openId && <TxnDetail txnId={openId} onClose={() => set("txn", "")} />}
    </div>
  );
}
