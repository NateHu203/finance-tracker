import { useEffect, useState, type DragEvent, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { CreditCard, Ellipsis, FileText, FileUp, LayoutGrid, List, ListFilter, Plus, Shapes, type LucideIcon } from "lucide-react";
import { useShell } from "./useShell";
import type { CardColor } from "@/core/types";
import { CARD_FACES } from "../cardColors";
import { countTxns, listAccounts } from "@/db/repo";
import { useQuery } from "../data";
import { UpdateNotice, useAvailableUpdate } from "./UpdateNotice";
import { checkForUpdate, isTauri, listenForFileDrops, type AvailableUpdate, type DroppedFile } from "../platform";

const NAV: Array<{ to: string; label: string; icon: LucideIcon; count?: boolean }> = [
  { to: "/overview", label: "Overview", icon: LayoutGrid },
  { to: "/transactions", label: "Transactions", icon: List, count: true },
  { to: "/categories", label: "Categories", icon: Shapes },
  { to: "/rules", label: "Rules", icon: ListFilter },
  { to: "/statements", label: "Statements", icon: FileText },
  { to: "/accounts", label: "Accounts", icon: CreditCard },
];

const TABS: Array<{ to: string; label: string; icon: LucideIcon; also?: string[] }> = [
  { to: "/overview", label: "Overview", icon: LayoutGrid },
  { to: "/transactions", label: "Transactions", icon: List },
  { to: "/accounts", label: "Accounts", icon: CreditCard },
  { to: "/more", label: "More", icon: Ellipsis, also: ["/categories", "/rules", "/statements"] },
];

/** The phone-width navigation: four tabs along the bottom, as on an iPhone.
 *  The update notice lives on More, so More carries a dot when a new version is out. */
export function TabBar({ check = checkForUpdate }: { check?: () => Promise<AvailableUpdate | null> }) {
  const { pathname } = useLocation();
  const update = useAvailableUpdate(check);
  return (
    <nav aria-label="Main" className="flex h-[58px] shrink-0 items-stretch justify-around border-t border-line bg-white/95 pb-1">
      {TABS.map(({ to, label, icon: Icon, also }) => {
        const on = pathname === to || !!also?.includes(pathname);
        const dot = to === "/more" && update;
        return (
          <Link
            key={to}
            to={to}
            aria-current={on ? "page" : undefined}
            aria-label={dot ? `${label}, version ${update.version} available` : undefined}
            className={`flex min-w-16 flex-col items-center justify-center gap-1 text-[10.5px] font-medium transition-colors duration-200 ${on ? "text-[#3B5BDB]" : "text-sheet-muted hover:text-sheet-ink"}`}
          >
            <span className="relative">
              <Icon size={19} strokeWidth={on ? 2 : 1.75} aria-hidden />
              {dot && <span aria-hidden className="absolute -top-0.5 -right-1 size-[7px] rounded-full bg-[#3B5BDB] ring-2 ring-white" />}
            </span>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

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
  /** Half width: the sidebar shrinks to icons, names move to tooltips. */
  const shell = useShell();
  const rail = shell === "rail";
  const phone = shell === "phone";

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

      {!phone && (
      <aside className={`relative z-10 flex shrink-0 flex-col pb-3.5 ${rail ? "w-[78px] px-2.5" : "w-[214px] px-2.5"}`}>
        <div data-tauri-drag-region className="h-[52px] shrink-0" />
        <nav aria-label="Main" className="flex flex-col gap-px">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              aria-label={rail ? n.label : undefined}
              title={rail ? n.label : undefined}
              className={({ isActive }) =>
                `flex items-center text-[13px] transition-colors duration-200 ${rail ? "h-9 justify-center rounded-md" : "justify-between px-2.5 py-[7px]"} ${
                  isActive
                    ? "bg-white/75 font-bold text-ink shadow-[0_1px_2px_rgba(16,18,23,.06),inset_0_0_0_.5px_rgba(16,18,23,.06)]"
                    : "font-medium text-[#3a3e47] hover:bg-black/[.045]"
                }`
              }
            >
              {rail ? (
                <n.icon size={17} strokeWidth={1.75} aria-hidden />
              ) : (
                <>
                  {n.label}
                  {n.count && txnCount ? <span className="num text-xs font-medium text-faint">{txnCount}</span> : null}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className={`flex items-center pt-[18px] pb-1.5 text-[11px] font-medium text-faint ${rail ? "justify-center" : "justify-between px-2.5"}`}>
          {!rail && "Accounts"}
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
              aria-label={rail ? a.name : undefined}
              title={rail ? a.name : undefined}
              className={`flex items-center text-[13px] font-medium text-[#3a3e47] transition-colors duration-200 hover:bg-black/[.045] ${
                rail ? "h-8 justify-center rounded-md" : "gap-[9px] px-2.5 py-[7px]"
              } ${loc.pathname === "/transactions" && accountParam === String(a.id) ? "bg-white/60" : ""}`}
            >
              <CardIcon color={a.color} />
              {!rail && <span className="min-w-0 truncate">{a.name}</span>}
            </Link>
          ))}
        </div>

        <div className="mt-auto" />
        <UpdateNotice compact={rail} />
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
      )}

      <main
        className={`@container relative z-10 flex min-w-0 flex-1 flex-col overflow-hidden text-sheet-ink ${
          phone ? "" : "my-2 mr-2 rounded-[10px] shadow-[0_0_0_.5px_rgba(0,0,0,.12),0_1px_2px_rgba(0,0,0,.04),0_14px_34px_-14px_rgba(0,0,0,.18)]"
        }`}
        style={{ background: "var(--sheet)" }}
      >
        {/* One tree in every shell, so crossing a width keeps pages mounted (open dialogs, typed text, scroll). */}
        {/* On a phone: room for the window's traffic lights, and something to drag the window by. */}
        <div data-tauri-drag-region className={phone ? "h-7 shrink-0" : "hidden"} />
        <div className="relative flex min-h-0 flex-1 flex-col">{children}</div>
        {phone && <TabBar />}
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
