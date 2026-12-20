import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { undoImport } from "@/db/importer";
import { listStatements, soleSourceCount, type StatementRow } from "@/db/repo";
import { useData, useQuery } from "../data";
import { Modal, PageHeader, primaryButton, quietButton, RowMenu, table } from "../kit";
import { removeStatementFile } from "../platform";
import { StatementPreview } from "../StatementPreview";
import { CardIcon } from "../shell/AppShell";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const short = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1].slice(0, 3)} ${Number(iso.slice(8, 10))}`;
const lastDay = (iso: string) => new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), 0)).getUTCDate();

/** "November 2026" for a whole month, "Dec 1–10 (so far)" for a partial one. */
export function period(s: StatementRow, today: string): string {
  const soFar = s.periodEnd.slice(0, 7) === today.slice(0, 7) ? " (so far)" : "";
  if (s.periodStart === s.periodEnd) return short(s.periodStart) + soFar;
  const sameMonth = s.periodStart.slice(0, 7) === s.periodEnd.slice(0, 7);
  if (sameMonth && Number(s.periodStart.slice(8)) <= 3 && Number(s.periodEnd.slice(8)) >= lastDay(s.periodEnd) - 3) {
    return `${MONTHS[Number(s.periodEnd.slice(5, 7)) - 1]} ${s.periodEnd.slice(0, 4)}`;
  }
  if (sameMonth) return `${short(s.periodStart)}–${Number(s.periodEnd.slice(8))}${soFar}`;
  return `${short(s.periodStart)} – ${short(s.periodEnd)}${soFar}`;
}

export function Statements({ onImport }: { onImport: () => void }) {
  const { db, today, changed } = useData();
  const navigate = useNavigate();
  const rows = useQuery(listStatements, []);
  const [menu, setMenu] = useState<number | null>(null);
  const [undo, setUndo] = useState<{ s: StatementRow; n: number } | null>(null);
  const [preview, setPreview] = useState<StatementRow | null>(null);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader title="Statements">
        <button onClick={onImport} className={primaryButton}>Import statement</button>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-8 pb-8 @max-[560px]:px-5">
        <p className="mt-1 text-[13px] text-sheet-muted">Every statement you've imported. Each transaction remembers which file and line it came from.</p>
        <table className={`${table} mt-5 @max-[560px]:table-fixed`}>
          <thead>
            <tr>
              <th scope="col">File</th>
              <th scope="col" className="@max-[560px]:hidden">Account</th>
              <th scope="col" className="@max-[560px]:hidden">Period</th>
              <th scope="col" className="!text-right whitespace-nowrap @max-[560px]:hidden">Transactions</th>
              <th scope="col" className="!text-right @max-[720px]:hidden">Imported</th>
              <th scope="col" className="w-10"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {rows?.map((s) => (
              <tr key={s.id} onClick={() => navigate(`/transactions?statement=${s.id}`)} className="cursor-pointer transition-colors duration-150 hover:bg-black/[.03]">
                <th scope="row" className="max-w-[260px] @max-[560px]:max-w-none">
                  <span className="block truncate">{s.fileName}</span>
                  {/* Narrow: the hidden columns, on one line under the name. */}
                  <span className="mt-0.5 hidden items-center gap-1.5 truncate text-xs font-normal text-sheet-muted @max-[560px]:flex">
                    <CardIcon color={s.accountColor} />
                    <span className="truncate">{s.accountName} · {period(s, today)} · {s.txnCount} txns</span>
                  </span>
                </th>
                <td className="text-sheet-muted @max-[560px]:hidden">
                  <span className="inline-flex items-center gap-2">
                    <CardIcon color={s.accountColor} />
                    {s.accountName}
                  </span>
                </td>
                <td className="text-sheet-muted @max-[560px]:hidden">{period(s, today)}</td>
                <td className="num text-right @max-[560px]:hidden">{s.txnCount}</td>
                <td className="text-right whitespace-nowrap text-sheet-muted @max-[720px]:hidden">{short(s.importedAt)}</td>
                <td className="text-right" onClick={(e) => e.stopPropagation()}>
                  <RowMenu label={`Actions for ${s.fileName}`} open={menu === s.id} onOpen={() => setMenu(s.id)} onClose={() => setMenu(null)}>
                    <button role="menuitem" onClick={() => navigate(`/transactions?statement=${s.id}`)}>View {s.txnCount} transactions</button>
                    <button role="menuitem" onClick={() => { setMenu(null); setPreview(s); }}>Preview original file</button>
                    <button
                      role="menuitem"
                      onClick={async () => {
                        setMenu(null);
                        setUndo({ s, n: await soleSourceCount(db, s.id) });
                      }}
                    >
                      Undo this import…
                    </button>
                  </RowMenu>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows?.length === 0 && <p className="mt-8 text-sm text-sheet-muted">No statements yet. Drop one anywhere in this window.</p>}
      </div>

      {preview && (
        <StatementPreview target={{ ...preview, subtitle: `${preview.accountName} · ${period(preview, today)}` }} onClose={() => setPreview(null)} />
      )}

      {undo && (
        <Modal label={`Undo import of ${undo.s.fileName}`} alert onClose={() => setUndo(null)}>
          <h2 className="font-bold text-sheet-hi">Undo import of {undo.s.fileName}</h2>
          <p className="mt-2 text-[13px] text-sheet-muted">
            Remove {undo.n} {undo.n === 1 ? "transaction" : "transactions"} that came only from this file?
            {undo.s.txnCount > undo.n && ` The other ${undo.s.txnCount - undo.n} also appear in another statement and stay.`}
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button onClick={() => setUndo(null)} className={quietButton}>Cancel</button>
            <button
              onClick={async () => {
                await undoImport(db, undo.s.id);
                await removeStatementFile(undo.s.storedPath);
                setUndo(null);
                changed();
              }}
              className={primaryButton}
            >
              Undo import
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
