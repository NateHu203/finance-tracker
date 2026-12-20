import { useState } from "react";
import { Plus } from "lucide-react";
import { pendingRecategorize, reapplyRules } from "@/db/importer";
import { deleteRule, listCategories, listRules, upsertRule } from "@/db/repo";
import { useData, useQuery } from "../data";
import { field, PageHeader, primaryButton, quietButton, RowMenu, table } from "../kit";

const EXCLUDE = "exclude";

export function Rules() {
  const { db, changed } = useData();
  const rules = useQuery(listRules, []);
  const cats = useQuery(listCategories, []);
  const pending = useQuery(pendingRecategorize, []);
  const [q, setQ] = useState("");
  const [menu, setMenu] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [pattern, setPattern] = useState("");
  const [target, setTarget] = useState("");

  const save = async (p: string, t: string) => {
    await upsertRule(db, p, t === EXCLUDE ? { exclude: true } : { categoryId: Number(t) });
    changed();
  };
  const shown = rules?.filter((r) => !q.trim() || r.pattern.includes(q.trim().toUpperCase()) || (r.categoryName ?? "").toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader title="Rules">
        <input aria-label="Search rules" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className={`${field} w-56 @max-[560px]:order-last @max-[560px]:w-full`} />
        <button onClick={() => setAdding(true)} className={`${quietButton} flex items-center gap-1.5`}>
          <Plus size={14} aria-hidden /> New rule
        </button>
      </PageHeader>

      <div className="min-h-0 flex-1 overflow-y-auto px-8 pb-8 @max-[560px]:px-5">
        <p className="mt-1 max-w-[640px] text-[13px] leading-relaxed text-sheet-muted">
          If a transaction's text contains the words on the left, it goes to the category on the right. Longer, more specific rules win. Ticking "Always" when you change a
          category on Transactions adds a rule here too.
        </p>

        {pending !== undefined && pending > 0 && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg bg-white px-4 py-3 text-[13px] shadow-[inset_0_0_0_1px_#E3E2DF]">
            <span className="text-sheet-muted">Changed a rule? Re-apply rules to past transactions. Ones you categorized by hand stay as they are.</span>
            <button
              onClick={async () => {
                await reapplyRules(db);
                changed();
              }}
              className={`${primaryButton} shrink-0`}
            >
              Re-categorize {pending}
            </button>
          </div>
        )}

        {adding && (
          <form
            className="mt-5 flex flex-wrap items-center gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!pattern.trim() || !target) return;
              await save(pattern, target);
              setAdding(false);
              setPattern("");
              setTarget("");
            }}
          >
            <input autoFocus aria-label="Text the transaction contains" value={pattern} onChange={(e) => setPattern(e.target.value)} placeholder="e.g. BLUE BOTTLE" className={`${field} min-w-[180px] flex-1 font-mono`} />
            <select aria-label="Category" value={target} onChange={(e) => setTarget(e.target.value)} className={field}>
              <option value="">Choose</option>
              {cats?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              <option value={EXCLUDE}>Excluded (not spending)</option>
            </select>
            <button type="submit" disabled={!pattern.trim() || !target} className={primaryButton}>Add rule</button>
            <button type="button" onClick={() => setAdding(false)} className={quietButton}>Cancel</button>
          </form>
        )}

        <table className={`${table} mt-5`}>
          <thead>
            <tr>
              <th scope="col">Text contains</th>
              <th scope="col">Category</th>
              <th scope="col" className="@max-[640px]:hidden">Source</th>
              <th scope="col" className="!text-right">Matches</th>
              <th scope="col" className="w-10"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {shown?.map((r) => (
              <tr key={r.id}>
                <th scope="row" className="font-mono !text-xs [overflow-wrap:anywhere]">{r.pattern}</th>
                <td>
                  {r.source === "user" ? (
                    <select
                      aria-label={`Category for ${r.pattern}`}
                      value={r.exclude ? EXCLUDE : String(r.categoryId ?? "")}
                      onChange={(e) => save(r.pattern, e.target.value)}
                      className="bg-transparent text-[13px] text-sheet-ink outline-none"
                    >
                      {cats?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      <option value={EXCLUDE}>Excluded</option>
                    </select>
                  ) : (
                    <span className={r.exclude ? "text-sheet-faint" : ""}>{r.exclude ? "Excluded" : r.categoryName}</span>
                  )}
                </td>
                <td className="text-sheet-muted @max-[640px]:hidden">{r.source === "user" ? "You" : "Built-in"}</td>
                <td className="num text-right text-sheet-muted">{r.matches}×</td>
                <td className="text-right">
                  {r.source === "user" && (
                    <RowMenu label={`Actions for ${r.pattern}`} open={menu === r.id} onOpen={() => setMenu(r.id)} onClose={() => setMenu(null)}>
                      <button
                        role="menuitem"
                        onClick={async () => {
                          setMenu(null);
                          await deleteRule(db, r.id);
                          changed();
                        }}
                      >
                        Delete rule
                      </button>
                    </RowMenu>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
