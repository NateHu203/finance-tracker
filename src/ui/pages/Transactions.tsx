import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Search } from "lucide-react";
import { formatCents } from "@/core/money";
import { listAccounts, listCategories, listStatements, listTxns, type TxnFilter, type TxnRow } from "@/db/repo";
import { CardIcon } from "../shell/AppShell";
import { CategoryChip } from "../CategoryChip";
import { useData, useQuery } from "../data";
import { TxnDetail } from "./TxnDetail";

const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = (m: string) => `${MONTH_LONG[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const dayHeader = (iso: string, today: string) =>
  `${iso === today ? "Today, " : ""}${MONTH_LONG[Number(iso.slice(5, 7)) - 1].slice(0, 3)} ${Number(iso.slice(8, 10))}`;
const money = (c: number) => (c < 0 ? `+${formatCents(-c)}` : formatCents(c));
const spent = (rows: TxnRow[]) => rows.filter((r) => !r.excluded).reduce((a, r) => a + r.amountCents, 0);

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

export function Transactions() {
  const { today } = useData();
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

  const excludedCount = rows?.filter((r) => r.excluded && r.kind !== "income").length ?? 0;
  const incomeCents = rows?.filter((r) => r.kind === "income").reduce((a, r) => a - r.amountCents, 0) ?? 0;

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <div data-tauri-drag-region className="flex shrink-0 flex-wrap items-center gap-2 px-7 pt-5">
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

        <div className="mx-[38px] mt-5 mb-1.5 flex items-baseline justify-between">
          <h1 className="num text-[30px] font-medium tracking-[-.03em] text-sheet-hi">{rows ? formatCents(spent(rows)) : ""}</h1>
          <span className="text-[13px] text-sheet-muted">
            {rows ? `${rows.length} transaction${rows.length === 1 ? "" : "s"}${excludedCount ? `, ${excludedCount} excluded` : ""}${incomeCents ? `, ${formatCents(incomeCents)} income` : ""}` : ""}
          </span>
        </div>
        <h2 className="sr-only">Transactions</h2>

        <ul aria-label="Transactions" className="min-h-0 flex-1 overflow-y-auto px-7 pb-8">
          {groups.map((g) => (
            <li key={g.day}>
              <div className="mt-3.5 mb-0.5 flex items-center justify-between rounded-md bg-[#F7F6F4] px-2.5 py-2 text-[13px] font-bold text-sheet-ink">
                <span>{dayHeader(g.day, today)}</span>
                <span className="num">{formatCents(spent(g.rows))}</span>
              </div>
              <ul>
                {g.rows.map((r) => (
                  <li
                    key={r.id}
                    className={`grid h-[46px] rounded-md grid-cols-[28px_minmax(0,1fr)_auto_24px_96px] items-center gap-3 border-b border-[#EFEEEB] px-2.5 text-sm transition-colors duration-150 hover:bg-black/[.03] ${openId === r.id ? "bg-black/[.03]" : ""}`}
                  >
                    <span aria-hidden className="grid size-7 place-items-center rounded-full bg-[#F1F0EE] text-[11px] font-bold text-[#5F6166]">
                      {r.merchant.charAt(0)}
                    </span>
                    <Link
                      to={`?${(() => { const n = new URLSearchParams(params); n.set("txn", String(r.id)); return n.toString(); })()}`}
                      className={`truncate font-medium ${r.excluded && r.kind !== "income" ? "text-sheet-faint" : "text-sheet-ink"}`}
                    >
                      {r.merchant}
                      <span className="sr-only">, {money(r.amountCents)}</span>
                    </Link>
                    <span className="flex justify-end">
                      <CategoryChip txn={r} />
                    </span>
                    <span title={r.accountName}>
                      <CardIcon name={r.accountName} />
                    </span>
                    <span className={`num text-right ${r.kind === "income" ? "font-bold text-income" : r.excluded ? "text-sheet-faint line-through" : "font-bold text-sheet-ink"}`}>{money(r.amountCents)}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
          {rows && rows.length === 0 && <li className="px-2.5 py-10 text-sm text-sheet-muted">No transactions match these filters.</li>}
        </ul>
      </div>
      {openId && <TxnDetail key={openId} txnId={openId} onClose={() => set("txn", "")} />}
    </div>
  );
}
