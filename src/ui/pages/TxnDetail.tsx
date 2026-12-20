import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown, FileText, X } from "lucide-react";
import { isDeposit } from "@/core/accounts";
import { formatCents } from "@/core/money";
import { setCountsAsIncome, setExcluded, setRepayment, setSplit } from "@/db/importer";
import { REPAYMENT, myShareCents, personBalance } from "@/core/split";
import { PersonPicker } from "../PersonPicker";
import { createPerson, getTxn, listPeople, setNote, splitRows, txnSources } from "@/db/repo";
import { CardIcon } from "../shell/AppShell";
import { CategoryChip } from "../CategoryChip";
import { useData, useQuery } from "../data";
import { StatementPreview, type PreviewTarget } from "../StatementPreview";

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

/** A field value that opens a PersonPicker under it. */
function PersonField({ label, empty, pickerLabel, noneLabel, txn, onChoose }: {
  label: string;
  empty: string;
  pickerLabel: string;
  noneLabel: string | null;
  txn: { personId: number | null; personName: string | null };
  onChoose: (personId: number | null) => Promise<void>;
}) {
  const { db } = useData();
  const people = useQuery(listPeople, []) ?? [];
  const [open, setOpen] = useState(false);
  const choose = async (personId: number | null) => {
    setOpen(false);
    await onChoose(personId);
  };
  return (
    <Field label={label}>
      <span className="relative inline-flex">
        <button
          aria-label={`${label}: ${txn.personName ?? empty}`}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-[3px] text-xs whitespace-nowrap transition-colors duration-150 ${
            txn.personName ? "bg-[#EEF1FB] text-[#3B5BDB]" : "bg-[#F1F0EE] text-sheet-muted hover:text-sheet-ink"
          }`}
        >
          {txn.personName ?? empty}
          <ChevronDown size={12} aria-hidden className="opacity-60" />
        </button>
        {open && (
          <PersonPicker
            label={pickerLabel}
            people={people}
            current={txn.personId}
            noneLabel={noneLabel}
            onClose={() => setOpen(false)}
            onPick={choose}
            onCreate={async (name) => choose(await createPerson(db, name))}
          />
        )}
      </span>
    </Field>
  );
}

export function TxnDetail({ txnId, onClose }: { txnId: number; onClose: () => void }) {
  const { db, changed } = useData();
  const txn = useQuery((d) => getTxn(d, txnId), [txnId]);
  const sources = useQuery((d) => txnSources(d, txnId), [txnId]);
  const [note, setNoteText] = useState("");
  const [preview, setPreview] = useState<PreviewTarget | null>(null);
  const splits = useQuery(splitRows, []);
  useEffect(() => setNoteText(txn?.note ?? ""), [txn?.id, txn?.note]);

  if (!txn) return null;
  const income = txn.kind === "income";
  // Money into checking is income or a transfer from your own money; it is never spending.
  const moneyIn = isDeposit(txn.accountKind) && txn.amountCents < 0;
  const split = txn.splitWays > 1;
  const repayment = txn.excludeReason === REPAYMENT;
  const canSplit = txn.kind === "charge" || txn.kind === "refund";
  const shown = split ? myShareCents(txn.amountCents, txn.splitWays) : txn.amountCents;
  const fmt = (c: number) => (c < 0 ? `+${formatCents(-c)}` : formatCents(c));
  const owed = repayment && txn.personId !== null && splits
    ? personBalance(splits, txn.personId)
    : null;
  const balance = owed?.owesCents ?? 0;

  return (
    <aside aria-label="Transaction details" className="flex w-[340px] shrink-0 flex-col @max-[560px]:absolute @max-[560px]:inset-0 @max-[560px]:z-30 @max-[560px]:w-full @max-[560px]:border-l-0 overflow-y-auto border-l border-line bg-white px-5 pt-4 pb-6 text-[13px] animate-[drawer-in_.28s_var(--ease)]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-bold text-sheet-hi">{txn.merchant}</h2>
          <p className={`num mt-1 text-2xl font-medium tracking-[-.02em] ${income ? "text-income" : repayment ? "text-sheet-muted" : txn.excluded ? "text-sheet-faint line-through" : "text-sheet-hi"}`}>
            {fmt(shown)}
          </p>
          {split && (
            <p className="mt-1 text-xs text-sheet-muted">
              Your half of {fmt(txn.amountCents)}
              {txn.personName && ` · ${txn.personName} pays ${fmt(txn.amountCents - shown)}`}
            </p>
          )}
          {repayment ? (
            <p className="mt-1 text-xs text-sheet-muted">Repayment · not counted as income</p>
          ) : (
            txn.excluded && !income && <p className="mt-1 text-xs text-sheet-muted">{txn.excludeReason ?? "Excluded"} · not counted as spending</p>
          )}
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
            <CardIcon color={txn.accountColor} />
            {txn.accountName}
          </span>
        </Field>
        {canSplit && (
          <label className="flex items-center justify-between border-b border-[#EFEEEB] py-2.5 text-sheet-muted">
            Split evenly
            <input
              type="checkbox"
              checked={split}
              onChange={async (e) => {
                await setSplit(db, [txn.id], e.target.checked ? { personId: null } : null);
                changed();
              }}
            />
          </label>
        )}
        {canSplit && split && (
          <PersonField
            label="With"
            empty="No one"
            pickerLabel="Split with"
            noneLabel="No one in particular"
            txn={txn}
            onChoose={async (personId) => {
              await setSplit(db, [txn.id], { personId });
              changed();
            }}
          />
        )}
        {moneyIn && (
          <PersonField
            label="Repayment from"
            empty="Not a repayment"
            pickerLabel="Repayment from"
            noneLabel={repayment ? "Not a repayment" : null}
            txn={repayment ? txn : { personId: null, personName: null }}
            onChoose={async (personId) => {
              await setRepayment(db, txn.id, personId);
              changed();
            }}
          />
        )}
        {repayment && txn.personName && (
          <div className="my-3 rounded-lg bg-[#F7F6F4] px-3 py-2.5 leading-relaxed">
            <div className="flex justify-between">
              <span className="text-sheet-muted">{txn.personName}’s part, all time</span>
              <span className="num">{formatCents(owed?.theirPartAllCents ?? 0)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-sheet-muted">Paid back</span>
              <span className="num">−{formatCents(owed?.paidBackCents ?? 0)}</span>
            </div>
            <div className="mt-1 flex justify-between border-t border-line pt-1.5 font-bold">
              <span>{balance < 0 ? `You owe ${txn.personName}` : "Still owes you"}</span>
              <span className={`num ${balance > 0 ? "text-[#B8322E]" : ""}`}>{formatCents(Math.abs(balance))}</span>
            </div>
          </div>
        )}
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
                aria-label={`View ${s.fileName}${where ? `, ${where.toLowerCase()}` : ""}`}
                onClick={() => setPreview(s)}
                className="mt-2 flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sheet-ink shadow-[inset_0_0_0_1px_#E3E2DF] transition-colors duration-150 hover:bg-black/[.04]"
              >
                <FileText size={18} strokeWidth={1.75} aria-hidden className="text-sheet-muted" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{s.fileName}</span>
                  {where && <span className="block text-xs text-sheet-muted">{where}</span>}
                </span>
                <span className="text-xs text-sheet-muted">View</span>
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
      {preview && <StatementPreview target={preview} onClose={() => setPreview(null)} />}
    </aside>
  );
}
