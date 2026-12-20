import { FileUp } from "lucide-react";

/** Shown until the first statement is imported. The whole sheet is the drop target (the shell handles the drop). */
export function FirstLaunch({ onChooseFile }: { onChooseFile: () => void }) {
  return (
    <div className="flex h-full flex-col p-7">
      <div data-tauri-drag-region className="h-6 shrink-0" />
      <div className="grid flex-1 place-items-center rounded-xl border border-dashed border-[#D9D8D4]">
        <div className="max-w-[380px] text-center">
          <FileUp size={28} strokeWidth={1.5} aria-hidden className="mx-auto text-sheet-muted" />
          <h1 className="mt-4 text-2xl font-bold tracking-[-.015em] text-sheet-hi">Drop your first statement here</h1>
          <p className="mt-2 text-sm text-sheet-muted">A Robinhood Gold card statement (PDF or CSV), or a Bank of America checking or credit card statement.</p>
          <button
            onClick={onChooseFile}
            className="mt-6 rounded-md bg-[#1B1C1F] px-4 py-2 text-[13px] font-bold text-sheet transition-transform duration-200 active:scale-[.97]"
          >
            Choose file
          </button>
          <p className="mt-8 text-xs text-sheet-faint">Statements stay on this Mac. Nothing is uploaded.</p>
          <p className="mt-1 text-xs text-sheet-faint">Import two or more months to compare with last month.</p>
        </div>
      </div>
    </div>
  );
}
