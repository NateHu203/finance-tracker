import { useEffect, useState, type ReactNode } from "react";
import { FileText, X } from "lucide-react";
import { formatCents } from "@/core/money";
import { setCountsAsIncome, setExcluded } from "@/db/importer";
import { getTxn, setNote, txnSources } from "@/db/repo";
import { CardIcon } from "../shell/AppShell";
import { CategoryChip } from "../CategoryChip";
import { useData, useQuery } from "../data";
import { openStatementFile } from "../platform";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const longDate = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-[#EFEEEB] py-2.5 text-sheet-muted">
      {label}
      <span className="min-w-0 text-right text-sheet-ink">{children}</span>
    </div>
  );
}

export function TxnDetail({ txnId, onClose }: { txnId: number; onClose: () => void }) {
  const { db, changed } = useData();
  const txn = useQuery((d) => getTxn(d, txnId), [txnId]);
  const sources = useQuery((d) => txnSources(d, txnId), [txnId]);
  const [note, setNoteText] = useState("");
  useEffect(() => setNoteText(txn?.note ?? ""), [txn?.id, txn?.note]);

  if (!txn) return null;
  const income = txn.kind === "income";
  // Money into checking is income or a transfer from your own money; it is never spending.
  const moneyIn = txn.accountName === "BoA Checking" && txn.amountCents < 0;

  return (
    <aside aria-label="Transaction details" className="flex w-[340px] shrink-0 flex-col overflow-y-auto border-l border-line bg-white px-5 pt-4 pb-6 text-[13px] animate-[drawer-in_.28s_var(--ease)]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-bold text-sheet-hi">{txn.merchant}</h2>
          <p className={`num mt-1 text-2xl font-medium tracking-[-.02em] ${income ? "text-income" : txn.excluded ? "text-sheet-faint line-through" : "text-sheet-hi"}`}>
            {txn.amountCents < 0 ? `+${formatCents(-txn.amountCents)}` : formatCents(txn.amountCents)}
          </p>
          {txn.excluded && !income && <p className="mt-1 text-xs text-sheet-muted">{txn.excludeReason ?? "Excluded"} · not counted as spending</p>}
        </div>
        <button aria-label="Close details" onClick={onClose} className="rounded-md p-1 text-sheet-muted hover:text-sheet-ink">
          <X size={16} aria-hidden />
        </button>
      </div>

      <div className="mt-4">
        <Field label="Date">{longDate(txn.txnDate)}</Field>
        <Field label="Category">
          <CategoryChip txn={txn} />
        </Field>
        <Field label="Account">
          <span className="inline-flex items-center gap-2">
            <CardIcon name={txn.accountName} />
            {txn.accountName}
          </span>
        </Field>
        <div className="border-b border-[#EFEEEB] py-2.5 text-sheet-muted">
          Statement text
          <p className="mt-1.5 font-mono text-xs break-words text-sheet-ink">{txn.rawDesc}</p>
        </div>
        <div className="border-b border-[#EFEEEB] py-2.5 text-sheet-muted">
          {sources && sources.length > 1 ? "Found in" : "Source"}
          {sources?.map((s) => {
            const where = s.page ? `Page ${s.page}${s.line ? `, line ${s.line}` : ""}` : s.line ? `Line ${s.line}` : "";
            return (
              <button
                key={s.statementId}
                aria-label={`Open ${s.fileName}${where ? `, ${where.toLowerCase()}` : ""}`}
                onClick={() => openStatementFile(s.storedPath)}
                className="mt-2 flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sheet-ink shadow-[inset_0_0_0_1px_#E3E2DF] transition-colors duration-150 hover:bg-black/[.04]"
              >
                <FileText size={18} strokeWidth={1.75} aria-hidden className="text-sheet-muted" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{s.fileName}</span>
                  {where && <span className="block text-xs text-sheet-muted">{where}</span>}
                </span>
                <span className="text-xs text-sheet-muted">Open</span>
              </button>
            );
          })}
        </div>
        {moneyIn ? (
          <label className="flex items-center justify-between border-b border-[#EFEEEB] py-2.5 text-sheet-muted">
            Counts as income
            <input
              type="checkbox"
              checked={income}
              onChange={async (e) => {
                await setCountsAsIncome(db, txn.id, e.target.checked);
                changed();
              }}
            />
          </label>
        ) : (
          <label className="flex items-center justify-between border-b border-[#EFEEEB] py-2.5 text-sheet-muted">
            Counts as spending
            <input
              type="checkbox"
              checked={!txn.excluded}
              onChange={async (e) => {
                await setExcluded(db, txn.id, !e.target.checked);
                changed();
              }}
            />
          </label>
        )}
        <label className="block py-2.5 text-sheet-muted">
          Note
          <textarea
            value={note}
            onChange={(e) => setNoteText(e.target.value)}
            onBlur={async () => {
              if ((txn.note ?? "") !== note) {
                await setNote(db, txn.id, note);
                changed();
              }
            }}
            rows={3}
            placeholder="Add a note"
            className="mt-1.5 block w-full resize-none rounded-md bg-white px-2.5 py-2 text-sheet-ink shadow-[inset_0_0_0_1px_#E3E2DF] outline-none placeholder:text-sheet-faint focus-visible:shadow-[inset_0_0_0_1px_#3B5BDB]"
          />
        </label>
      </div>
    </aside>
  );
}
