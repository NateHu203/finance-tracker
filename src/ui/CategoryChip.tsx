import { useState } from "react";
import { ChevronDown, Plus } from "lucide-react";
import { setCategory } from "@/db/importer";
import { REPAYMENT } from "@/core/split";
import { createCategory, listCategories, type TxnRow } from "@/db/repo";
import { CategoryPicker } from "./CategoryPicker";
import { useData, useQuery } from "./data";

/** A transaction's category: a chip that opens the picker, a "Categorize" button when empty, "Income", or "Excluded". */
export function CategoryChip({ txn }: { txn: TxnRow }) {
  const { db, changed } = useData();
  const categories = useQuery(listCategories, []) ?? [];
  const [open, setOpen] = useState(false);

  if (txn.kind === "income") {
    return <span className="rounded-md bg-[#E8F4EE] px-2.5 py-[3px] text-xs text-income">Income</span>;
  }
  if (txn.excludeReason === REPAYMENT) {
    return <span className="rounded-md bg-[#EEF1FB] px-2.5 py-[3px] text-xs text-[#3B5BDB]">Repayment</span>;
  }
  if (txn.excluded) {
    return <span className="rounded-md bg-[#F1F0EE] px-2.5 py-[3px] text-xs text-sheet-faint">Excluded</span>;
  }

  const apply = async (categoryId: number, always: boolean) => {
    setOpen(false);
    await setCategory(db, txn.id, categoryId, always);
    changed();
  };

  return (
    <span className="relative inline-flex min-w-0 max-w-full">
      {txn.categoryName ? (
        <button
          aria-label={`Category: ${txn.categoryName}. Change`}
          aria-expanded={open}
          onClick={(e) => {
            e.stopPropagation();
            setOpen((o) => !o);
          }}
          className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-md bg-[#F1F0EE] px-2.5 py-[3px] text-xs whitespace-nowrap text-sheet-muted transition-colors duration-150 hover:text-sheet-ink"
        >
          <span className="truncate">{txn.categoryName}</span>
          <ChevronDown size={12} aria-hidden className="shrink-0 opacity-60" />
        </button>
      ) : (
        <button
          aria-label="Uncategorized. Choose a category"
          aria-expanded={open}
          onClick={(e) => {
            e.stopPropagation();
            setOpen((o) => !o);
          }}
          className="inline-flex items-center gap-1 rounded-md px-2 py-[3px] text-xs whitespace-nowrap text-sheet-ink shadow-[inset_0_0_0_1px_#C9C8C4] transition-colors duration-150 hover:bg-black/[.06]"
        >
          <Plus size={12} aria-hidden />
          Categorize
        </button>
      )}
      {open && (
        <CategoryPicker
          merchantKey={txn.descKey}
          current={txn.categoryId}
          categories={categories}
          onClose={() => setOpen(false)}
          onPick={apply}
          onCreate={async (name, always) => apply(await createCategory(db, name), always)}
        />
      )}
    </span>
  );
}
