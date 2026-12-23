import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { MoreHorizontal } from "lucide-react";
import { useShell } from "./shell/useShell";

/** Page title row; the empty space drags the window. */
export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div data-tauri-drag-region className="flex shrink-0 flex-wrap items-center gap-3 px-8 pt-6 pb-2 @max-[560px]:px-5 @max-[560px]:pt-3">
      <h1 className="mr-auto text-[26px] font-bold tracking-[-.02em] text-sheet-hi">{title}</h1>
      {children}
    </div>
  );
}

export const primaryButton = "rounded-md bg-[#1B1C1F] px-3.5 py-[7px] text-[12.5px] font-bold text-sheet transition-transform duration-200 active:scale-[.97] disabled:opacity-50";
export const quietButton = "rounded-md px-3 py-[7px] text-[12.5px] text-sheet-ink shadow-[inset_0_0_0_1px_#D9D8D4] transition-colors duration-150 hover:bg-black/[.05] disabled:opacity-50";
export const field = "rounded-md h-9 bg-white px-2.5 text-[13px] text-sheet-ink shadow-[inset_0_0_0_1px_#E3E2DF] outline-none placeholder:text-sheet-faint focus-visible:shadow-[inset_0_0_0_1px_#3B5BDB]";
export const table = "w-full border-collapse text-[13px] [&_th]:text-left [&_thead_th]:py-2 [&_thead_th]:text-xs [&_thead_th]:font-medium [&_thead_th]:text-sheet-faint [&_tbody_tr]:border-t [&_tbody_tr]:border-line [&_td]:py-2.5 [&_tbody_th]:py-2.5 [&_tbody_th]:font-medium";

/** Closes on outside click or Escape. */
function useDismiss(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [onClose]);
  return ref;
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Keeps Tab inside a dialog: focus moves in when it opens, wraps at either end, and goes back where it was on close. */
function useFocusTrap(ref: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const before = document.activeElement as HTMLElement | null;
    const items = () => [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (!box.contains(document.activeElement)) (items()[0] ?? box).focus();
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const all = items();
      if (!all.length) return e.preventDefault();
      const first = all[0], last = all[all.length - 1];
      const at = document.activeElement;
      if (e.shiftKey ? at === first || !box.contains(at) : at === last || !box.contains(at)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      if (before?.isConnected) before.focus();
    };
  }, [ref]);
}

/** A ⋯ button with a menu of actions. */
export function RowMenu({ label, open, onOpen, onClose, children }: { label: string; open: boolean; onOpen: () => void; onClose: () => void; children: ReactNode }) {
  return (
    <span className="relative inline-flex">
      <button aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={(e) => { e.stopPropagation(); open ? onClose() : onOpen(); }} className="rounded-md p-1 text-sheet-muted hover:text-sheet-ink">
        <MoreHorizontal size={16} aria-hidden />
      </button>
      {open && <Menu label={label} onClose={onClose}>{children}</Menu>}
    </span>
  );
}

function Menu({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const ref = useDismiss(onClose);
  return (
    <div ref={ref} role="menu" aria-label={label} onClick={(e) => e.stopPropagation()} className="absolute top-full right-0 z-40 mt-1 w-[210px] rounded-lg [&_[role=menuitem]]:rounded-md bg-popover p-1.5 text-[13px] shadow-[0_0_0_1px_rgba(0,0,0,.08),0_16px_34px_-12px_rgba(0,0,0,.18)] [&_[role=menuitem]]:block [&_[role=menuitem]]:w-full [&_[role=menuitem]]:px-2.5 [&_[role=menuitem]]:py-2 [&_[role=menuitem]]:text-left [&_[role=menuitem]:hover]:bg-black/[.06]">
      {children}
    </div>
  );
}

/** A modal over the sheet (`wide`: a large one over the whole window). `alert` makes it an alertdialog (for destructive confirmations). */
export function Modal({ label, alert, wide, onClose, children }: { label: string; alert?: boolean; wide?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useDismiss(onClose);
  useFocusTrap(ref);
  // At phone width every dialog rises from the bottom edge, full width, like an iPhone sheet.
  const sheet = useShell() === "phone";
  const size = sheet
    ? `${wide ? "flex h-[92%] flex-col overflow-hidden" : "max-h-[92%] overflow-y-auto px-5 pt-5 pb-7"} w-full rounded-t-xl animate-[sheet-up_.3s_var(--ease)]`
    : `${wide ? "flex h-[88vh] w-[min(940px,92vw)] flex-col overflow-hidden" : "w-[380px] p-6"} rounded-xl`;
  const modal = (
    <div className={`fixed inset-0 z-40 grid bg-black/20 ${sheet ? "items-end" : "place-items-center"}`}>
      <div
        ref={ref}
        role={alert ? "alertdialog" : "dialog"}
        aria-modal="true"
        tabIndex={-1}
        aria-label={label}
        data-sheet={sheet || undefined}
        className={`${size} bg-white text-sm outline-none text-sheet-ink shadow-[0_0_0_.5px_rgba(0,0,0,.08),0_30px_60px_-20px_rgba(0,0,0,.22)]`}
      >
        {children}
      </div>
    </div>
  );
  // Always portaled: it covers the whole window from outside any transformed ancestor (like the sliding detail
  // panel), and its place in the tree stays the same when the window crosses into phone width.
  return createPortal(modal, document.body);
}
