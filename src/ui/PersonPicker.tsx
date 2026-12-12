import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Plus, User } from "lucide-react";
import type { Person } from "@/db/repo";

/** Choose who a split (or a repayment) is with, or create a new person. Styled like CategoryPicker. */
export function PersonPicker({ label, people, current, noneLabel, onPick, onCreate, onClose, footer }: {
  label: string;
  people: Person[];
  current: number | null;
  noneLabel: string | null;
  onPick: (personId: number | null) => void;
  onCreate: (name: string) => void;
  onClose: () => void;
  footer?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");

  useEffect(() => {
    const down = (e: MouseEvent) => !box.current?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    box.current?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [onClose]);

  const item = "flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left transition-colors duration-150 hover:bg-black/[.06]";
  const dot = "grid size-[22px] shrink-0 place-items-center rounded-full text-[10px] font-bold";

  return (
    <div
      ref={box}
      role="dialog"
      aria-label={label}
      className="absolute top-full right-0 z-40 mt-1 w-[272px] rounded-lg bg-popover p-2 text-sm text-sheet-ink shadow-[0_0_0_1px_rgba(0,0,0,.08),0_16px_34px_-12px_rgba(0,0,0,.18)]"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="px-2.5 pt-1 pb-2 text-xs text-sheet-muted">{label}</div>
      {people.map((p) => (
        <button key={p.id} onClick={() => onPick(p.id)} className={`${item} ${p.id === current ? "bg-black/[.08] text-ink" : "text-sheet-muted"}`}>
          <span aria-hidden className={`${dot} bg-[#F1F0EE] text-[#5F6166]`}>{p.name.charAt(0)}</span>
          <span className="flex-1 truncate">{p.name}</span>
          {p.id === current && <Check size={14} strokeWidth={2.5} aria-hidden />}
        </button>
      ))}
      {noneLabel && (
        <button onClick={() => onPick(null)} className={`${item} text-sheet-muted`}>
          <span aria-hidden className={`${dot} shadow-[inset_0_0_0_1px_#D9D8D4]`}>
            <User size={12} aria-hidden />
          </span>
          {noneLabel}
        </button>
      )}
      {naming ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) onCreate(name);
          }}
        >
          <input
            autoFocus
            aria-label="New person's name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Person name"
            className="w-full rounded-md bg-white px-2.5 py-2 text-sheet-ink outline-none placeholder:text-sheet-faint focus-visible:outline-2 focus-visible:outline-[#3B5BDB]"
          />
        </form>
      ) : (
        <button onClick={() => setNaming(true)} className={`${item} text-sheet-muted`}>
          <Plus size={14} aria-hidden /> New person
        </button>
      )}
      {footer && <div className="mt-1.5 flex items-center justify-between gap-3 border-t border-line px-2 pt-2.5 pb-0.5">{footer}</div>}
    </div>
  );
}
