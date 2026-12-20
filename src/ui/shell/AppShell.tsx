import { useEffect, useState, type DragEvent, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { FileUp, Plus } from "lucide-react";
import type { CardColor } from "@/core/types";
import { CARD_FACES } from "../cardColors";
import { countTxns, listAccounts } from "@/db/repo";
import { useQuery } from "../data";
import { UpdateNotice } from "./UpdateNotice";
import { isTauri, listenForFileDrops, type DroppedFile } from "../platform";

const NAV = [
  { to: "/overview", label: "Overview" },
  { to: "/transactions", label: "Transactions", count: true },
  { to: "/categories", label: "Categories" },
  { to: "/rules", label: "Rules" },
  { to: "/statements", label: "Statements" },
  { to: "/accounts", label: "Accounts" },
];

/** The small glossy card that stands for an account. */
export function CardIcon({ color, className = "" }: { color: CardColor; className?: string }) {
  return (
    <i
      aria-hidden
      className={`relative inline-block h-[13px] w-5 shrink-0 overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,.2)] ${className}`}
      style={{ background: CARD_FACES[color].bg }}
    >
      <span className="absolute inset-0 bg-[linear-gradient(115deg,transparent_30%,rgba(255,255,255,.55)_45%,transparent_60%)]" />
    </i>
  );
}

async function readBrowserDrop(e: DragEvent): Promise<DroppedFile[]> {
  return Promise.all(
    [...e.dataTransfer.files].map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })),
  );
}

export function AppShell({ children, onFiles, onChooseFile }: {
  children: ReactNode;
  onFiles: (files: DroppedFile[]) => void;
  onChooseFile: () => void;
}) {
  const accounts = useQuery(listAccounts, []);
  const txnCount = useQuery(countTxns, []);
  const [dragging, setDragging] = useState(false);
  const loc = useLocation();
  const accountParam = new URLSearchParams(loc.search).get("account");

  useEffect(() => {
    let off: (() => void) | undefined;
    listenForFileDrops({ hover: setDragging, drop: onFiles }).then((u) => (off = u));
    return () => off?.();
  }, [onFiles]);

  return (
    <div
      className="relative flex h-full bg-[#ECEEF3]"
      onDragOver={(e) => {
        if (isTauri()) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
      onDrop={async (e) => {
        if (isTauri()) return;
        e.preventDefault();
        setDragging(false);
        onFiles(await readBrowserDrop(e));
      }}
    >
      {/* ambient light behind the glass sidebar */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-70"
        style={{
          background:
            "radial-gradient(500px 360px at 0% 0%, rgba(205,214,255,.75), transparent 65%), radial-gradient(420px 400px at 10% 100%, rgba(214,238,229,.7), transparent 65%), radial-gradient(360px 300px at 100% 40%, rgba(244,233,247,.6), transparent 60%)",
        }}
      />

      <aside className="relative z-10 flex w-[214px] shrink-0 flex-col px-2.5 pb-3.5">
        <div data-tauri-drag-region className="h-[52px] shrink-0" />
        <nav aria-label="Main" className="flex flex-col gap-px">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              className={({ isActive }) =>
                `flex items-center justify-between px-2.5 py-[7px] text-[13px] transition-colors duration-200 ${
                  isActive
                    ? "bg-white/75 font-bold text-ink shadow-[0_1px_2px_rgba(16,18,23,.06),inset_0_0_0_.5px_rgba(16,18,23,.06)]"
                    : "font-medium text-[#3a3e47] hover:bg-black/[.045]"
                }`
              }
            >
              {n.label}
              {n.count && txnCount ? <span className="num text-xs font-medium text-faint">{txnCount}</span> : null}
            </NavLink>
          ))}
        </nav>

        <div className="flex items-center justify-between px-2.5 pt-[18px] pb-1.5 text-[11px] font-medium text-faint">
          Accounts
          <Link
            to="/accounts?new=1"
            aria-label="Add account"
            title="Add account"
            className="grid size-[18px] place-items-center rounded-[5px] text-ink-muted transition-colors duration-200 hover:bg-black/[.06] hover:text-ink"
          >
            <Plus size={12} strokeWidth={2} aria-hidden />
          </Link>
        </div>
        <div className="flex flex-col gap-px">
          {accounts?.filter((a) => !a.hidden).map((a) => (
            <Link
              key={a.id}
              to={`/transactions?account=${a.id}`}
              className={`flex items-center gap-[9px] px-2.5 py-[7px] text-[13px] font-medium text-[#3a3e47] transition-colors duration-200 hover:bg-black/[.045] ${
                loc.pathname === "/transactions" && accountParam === String(a.id) ? "bg-white/60" : ""
              }`}
            >
              <CardIcon color={a.color} />
              {a.name}
            </Link>
          ))}
        </div>

        <div className="mt-auto" />
        <UpdateNotice />
        <button
          type="button"
          onClick={onChooseFile}
          aria-label="Import a statement (PDF or CSV)"
          title="Import a statement: drop a PDF or CSV anywhere, or click to choose one"
          className="grid h-11 place-items-center rounded-lg bg-white/35 text-ink-muted shadow-[inset_0_0_0_1px_rgba(16,18,23,.08)] transition-all duration-300 hover:bg-white/70 hover:text-ink"
        >
          <FileUp size={18} strokeWidth={1.75} aria-hidden />
        </button>
      </aside>

      <main
        className="@container relative z-10 my-2 mr-2 rounded-[10px] flex min-w-0 flex-1 flex-col overflow-hidden text-sheet-ink shadow-[0_0_0_.5px_rgba(0,0,0,.12),0_1px_2px_rgba(0,0,0,.04),0_14px_34px_-14px_rgba(0,0,0,.18)]"
        style={{ background: "var(--sheet)" }}
      >
        {children}
      </main>

      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-50 grid place-items-center bg-black/25 backdrop-blur-[2px]">
          <div className="flex items-center gap-3 bg-sheet px-6 py-4 text-sm font-medium text-sheet-ink shadow-[0_0_0_1px_rgba(255,255,255,.12)]">
            <FileUp size={18} strokeWidth={1.75} aria-hidden />
            Drop to import
          </div>
        </div>
      )}
    </div>
  );
}
