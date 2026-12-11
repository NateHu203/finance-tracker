import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import type { Category } from "@/core/types";

/**
 * The popover behind a category chip. Picking applies at once; with "Always"
 * ticked the merchant goes to that category from now on.
 */
export function CategoryPicker({ merchantKey, current, categories, onPick, onCreate, onClose }: {
  merchantKey: string;
  current: number | null;
  categories: Category[];
  onPick: (categoryId: number, always: boolean) => void;
  onCreate: (name: string, always: boolean) => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [always, setAlways] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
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

  const target = hover ?? categories.find((c) => c.id === current)?.name ?? "this category";

  return (
    <div
      ref={box}
      role="dialog"
      aria-label="Choose category"
      className="absolute top-full right-0 z-40 mt-1 w-[250px] rounded-lg bg-popover p-2 text-sm text-sheet-ink shadow-[0_0_0_1px_rgba(0,0,0,.08),0_16px_34px_-12px_rgba(0,0,0,.18)]"
      onClick={(e) => e.stopPropagation()}
    >
      {categories.map((c) => (
        <button
          key={c.id}
          onMouseEnter={() => setHover(c.name)}
          onMouseLeave={() => setHover(null)}
          onClick={() => onPick(c.id, always)}
          className={`block w-full rounded-md px-2.5 py-2 text-left transition-colors duration-150 hover:bg-black/[.06] ${c.id === current ? "bg-black/[.08] text-ink" : "text-sheet-muted"}`}
        >
          {c.name}
        </button>
      ))}
      {naming ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) onCreate(name, always);
          }}
        >
          <input
            autoFocus
            aria-label="New category name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Category name"
            className="w-full rounded-md bg-white px-2.5 py-2 text-sheet-ink outline-none placeholder:text-sheet-faint focus-visible:outline-2 focus-visible:outline-[#3B5BDB]"
          />
        </form>
      ) : (
        <button onClick={() => setNaming(true)} className="flex w-full items-center gap-1.5 rounded-md px-2.5 py-2 text-left text-sheet-muted hover:bg-black/[.06]">
          <Plus size={14} aria-hidden /> New category
        </button>
      )}
      <label className="mt-1.5 flex items-start gap-2 border-t border-line px-1.5 pt-2.5 pb-1 leading-snug text-sheet-ink">
        <input type="checkbox" checked={always} onChange={(e) => setAlways(e.target.checked)} className="mt-[3px] accent-white" />
        <span>
          Always put {merchantKey} in {target}
        </span>
      </label>
    </div>
  );
}
