import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { formatCents } from "@/core/money";
import { applyShare } from "@/core/split";
import { useShareMode } from "../shareMode";
import { categoryHistory, categoryTotals, monthsWithData, pickOverviewMonth, prevMonth } from "@/core/stats";
import { categoryMerchants, createCategory, listCategories, mergeCategory, renameCategory, spendRows } from "@/db/repo";
import { MonthBars } from "../charts/MonthBars";
import { ShareBar } from "../charts/ShareBar";
import { useData, useQuery } from "../data";
import { field, Modal, PageHeader, primaryButton, quietButton, table } from "../kit";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = (m: string) => MONTHS[Number(m.slice(5, 7)) - 1];
const dollars = (c: number) => formatCents(Math.round(c / 100) * 100).replace(/\.00$/, "");

type Dialog = { kind: "rename" | "merge" | "new" } | null;

export function Categories() {
  const { db, today, changed } = useData();
  const [params, setParams] = useSearchParams();
  const raw = useQuery(spendRows, []);
  const [mode] = useShareMode();
  const spend = raw ? applyShare(raw, mode) : undefined;
  const cats = useQuery(listCategories, []);
  const view = spend ? pickOverviewMonth(spend, today, params.get("month") ?? undefined) : undefined;
  const month = view?.month ?? "";
  const totals = spend && view ? categoryTotals(spend, view.month, view.asOf) : [];
  // Every category shows, even at $0 this month, so it can be renamed or merged.
  const rows = (cats ?? []).map((c) => totals.find((t) => t.categoryId === c.id) ?? { categoryId: c.id, cents: 0, deltaVsPrevSameDay: null })
    .sort((a, b) => b.cents - a.cents);
  const selectedId = Number(params.get("category")) || rows[0]?.categoryId || null;
  const selected = cats?.find((c) => c.id === selectedId) ?? null;
  const selTotal = rows.find((r) => r.categoryId === selectedId);
  const merchants = useQuery((d) => (month && selectedId ? categoryMerchants(d, selectedId, month, mode) : Promise.resolve([])), [month, selectedId, mode]);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [text, setText] = useState("");
  const [into, setInto] = useState("");

  const set = (k: string, v: string) => {
    const n = new URLSearchParams(params);
    n.set(k, v);
    setParams(n, { replace: true });
  };
  const open = (kind: "rename" | "merge" | "new") => {
    setText(kind === "rename" ? selected?.name ?? "" : "");
    setInto("");
    setDialog({ kind });
  };
  const done = () => {
    setDialog(null);
    changed();
  };

  const months = spend ? monthsWithData(spend).reverse() : [];
  const named = rows.filter((r) => r.cents > 0).map((r) => ({ id: String(r.categoryId), name: cats?.find((c) => c.id === r.categoryId)?.name ?? "", cents: r.cents }));
  const visits = merchants?.reduce((a, m) => a + m.visits, 0) ?? 0;
  const delta = selTotal?.deltaVsPrevSameDay ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader title="Categories">
        {months.length > 0 && (
          <select aria-label="Month" value={month} onChange={(e) => set("month", e.target.value)} className={field}>
            {months.map((m) => <option key={m} value={m}>{monthName(m)} {m.slice(0, 4)}</option>)}
          </select>
        )}
      </PageHeader>

      <div className="min-h-0 flex-1 overflow-y-auto px-8 pb-8 @max-[560px]:px-5">
        {named.length > 0 && (
          <section aria-label={`${monthName(month)} spending by category`} className="mt-4">
            <ShareBar
              parts={named}
              selected={selectedId ? String(selectedId) : null}
              label={named.map((p) => `${p.name} ${Math.round((p.cents / named.reduce((a, x) => a + x.cents, 0)) * 100)}%`).join(", ")}
            />
          </section>
        )}

        <div className="mt-7 grid grid-cols-[220px_1fr] gap-8 @max-[640px]:mt-5 @max-[640px]:grid-cols-1 @max-[640px]:gap-5">
          {/* Narrow: a strip of chips that scrolls sideways on its own. */}
          <div className="flex flex-col @max-[640px]:-mx-5 @max-[640px]:flex-row @max-[640px]:gap-1.5 @max-[640px]:overflow-x-auto @max-[640px]:px-5 @max-[640px]:pb-1">
            {rows.map((r) => {
              const name = cats?.find((c) => c.id === r.categoryId)?.name ?? "";
              const on = r.categoryId === selectedId;
              return (
                <button
                  key={r.categoryId}
                  aria-pressed={on}
                  onClick={() => set("category", String(r.categoryId))}
                  className={`flex justify-between rounded-md px-3 py-2.5 text-left text-sm transition-colors duration-150 @max-[640px]:shrink-0 @max-[640px]:gap-2 @max-[640px]:rounded-full @max-[640px]:py-1.5 @max-[640px]:whitespace-nowrap @max-[640px]:shadow-[inset_0_0_0_1px_var(--line)] ${on ? "bg-black/[.07] font-bold text-sheet-hi" : "text-sheet-muted hover:text-sheet-ink"}`}
                >
                  {name}
                  <span className="num">{dollars(r.cents)}</span>
                </button>
              );
            })}
            <button onClick={() => open("new")} className="mt-1 flex items-center gap-1.5 rounded-md px-3 py-2.5 text-left text-sm text-sheet-muted hover:text-sheet-ink @max-[640px]:mt-0 @max-[640px]:shrink-0 @max-[640px]:py-1.5 @max-[640px]:whitespace-nowrap">
              <Plus size={14} aria-hidden /> New category
            </button>
          </div>

          {selected && (
            <div className="min-w-0">
              <h2 className="text-xl font-bold text-sheet-hi">
                {selected.name} <span className="num font-medium">{dollars(selTotal?.cents ?? 0)}</span>
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-x-4 text-[13px] text-sheet-muted">
                {delta !== null && Math.abs(delta) >= 100 && (
                  <span>
                    <span className="font-bold" style={{ color: delta > 0 ? "var(--over)" : "var(--under)" }}>
                      {dollars(Math.abs(delta))} {delta > 0 ? "more" : "less"}
                    </span>{" "}
                    than {view?.isComplete ? monthName(prevMonth(month)) : `this point in ${monthName(prevMonth(month))}`}
                  </span>
                )}
                <button onClick={() => open("rename")} className="hover:text-sheet-ink">Rename</button>
                <button onClick={() => open("merge")} className="hover:text-sheet-ink">Merge into…</button>
              </div>

              {spend && (
                <div className="mt-6">
                  <MonthBars months={categoryHistory(spend, selected.id, month)} current={month} />
                </div>
              )}

              {merchants && merchants.length > 0 ? (
                <>
                  <table className={`${table} mt-7`}>
                    <thead>
                      <tr><th scope="col">Where it went</th><th scope="col" className="w-20 !text-right">Visits</th><th scope="col" className="w-24 !text-right">Amount</th></tr>
                    </thead>
                    <tbody>
                      {merchants.map((m) => (
                        <tr key={m.merchant}>
                          <th scope="row">{m.merchant}</th>
                          <td className="num text-right text-sheet-muted">{m.visits}</td>
                          <td className="num text-right font-bold">{dollars(m.cents)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <Link to={`/transactions?month=${month}&category=${selected.id}`} className="mt-4 inline-block text-[13px] text-sheet-muted hover:text-sheet-ink">
                    View these {visits} transactions
                  </Link>
                </>
              ) : (
                <p className="mt-7 text-[13px] text-sheet-muted">Nothing in {selected.name} in {monthName(month)}.</p>
              )}
            </div>
          )}
        </div>
      </div>

      {dialog && (
        <Modal label={dialog.kind === "merge" ? `Merge ${selected?.name}` : dialog.kind === "rename" ? `Rename ${selected?.name}` : "New category"} onClose={() => setDialog(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (dialog.kind === "merge" && selected && into) await mergeCategory(db, selected.id, Number(into));
              else if (dialog.kind === "rename" && selected && text.trim()) await renameCategory(db, selected.id, text);
              else if (dialog.kind === "new" && text.trim()) set("category", String(await createCategory(db, text)));
              else return;
              if (dialog.kind === "merge") set("category", into);
              done();
            }}
          >
            <h2 className="font-bold text-sheet-hi">
              {dialog.kind === "merge" ? `Merge ${selected?.name} into another category` : dialog.kind === "rename" ? `Rename ${selected?.name}` : "New category"}
            </h2>
            {dialog.kind === "merge" ? (
              <>
                <p className="mt-1.5 text-[13px] text-sheet-muted">Its transactions and rules move over, and {selected?.name} is deleted.</p>
                <select aria-label="Merge into" value={into} onChange={(e) => setInto(e.target.value)} className={`${field} mt-4 w-full`}>
                  <option value="">Choose a category</option>
                  {cats?.filter((c) => c.id !== selected?.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </>
            ) : (
              <input autoFocus aria-label="Category name" value={text} onChange={(e) => setText(e.target.value)} className={`${field} mt-4 w-full`} />
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setDialog(null)} className={quietButton}>Cancel</button>
              <button type="submit" disabled={dialog.kind === "merge" ? !into : !text.trim()} className={primaryButton}>
                {dialog.kind === "merge" ? "Merge" : dialog.kind === "rename" ? "Rename" : "Add category"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
