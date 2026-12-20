import { useSearchParams } from "react-router-dom";
import { useState } from "react";
import type { Account } from "@/core/types";
import { accountStats, listAccounts } from "@/db/repo";
import { CARD_FACES } from "../cardColors";
import { useQuery } from "../data";
import { PageHeader, primaryButton } from "../kit";
import { AccountDialog, KIND_LABEL } from "./AccountDialog";

/** Every account as a card face; hidden ones last and faded. Click one to edit it. */
export function Accounts() {
  const accounts = useQuery(listAccounts, []);
  const stats = useQuery(accountStats, []);
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<Account | null>(null);
  const adding = params.get("new") === "1";
  const close = () => {
    setEditing(null);
    if (adding) setParams((p) => (p.delete("new"), p), { replace: true });
  };
  const ordered = [...(accounts ?? [])].sort((a, b) => Number(a.hidden) - Number(b.hidden));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader title="Accounts">
        <button onClick={() => setParams({ new: "1" })} className={`${primaryButton} whitespace-nowrap`}>Add account</button>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-8 pb-8">
        <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(170px,230px))] gap-3">
          {ordered.map((a) => {
            const n = stats?.get(a.id)?.txns ?? 0;
            const face = CARD_FACES[a.color];
            return (
              <button
                key={a.id}
                onClick={() => setEditing(a)}
                className={`flex min-w-0 flex-col gap-2 rounded-[10px] p-2.5 text-left shadow-[inset_0_0_0_1px_var(--line)] transition-colors duration-150 hover:bg-black/[.025] ${a.hidden ? "opacity-55" : ""}`}
              >
                <span
                  className="flex aspect-[1.586] w-full min-w-0 flex-col justify-between rounded-lg px-3 py-2.5 text-[12.5px] font-medium shadow-[inset_0_0_0_.5px_rgba(0,0,0,.2)]"
                  style={{ background: face.bg, color: face.ink }}
                >
                  <span className="truncate">{a.name}</span>
                  {a.last4s[0] && <span className="num self-end tracking-[.08em] opacity-90">••{a.last4s[0]}</span>}
                </span>
                <span className="flex justify-between gap-2 px-0.5 text-xs text-sheet-muted">
                  <span className="whitespace-nowrap">{a.hidden ? "Hidden" : KIND_LABEL[a.kind]}</span>
                  <span className="num whitespace-nowrap text-sheet-faint">{n ? `${n} txns` : "No txns yet"}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {(editing || adding) && (
        <AccountDialog
          account={editing ?? undefined}
          hasStatements={!!editing && (stats?.get(editing.id)?.statements ?? 0) > 0}
          usedColors={accounts?.map((a) => a.color)}
          onSaved={close}
          onClose={close}
        />
      )}
    </div>
  );
}
