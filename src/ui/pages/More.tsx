import { Link } from "react-router-dom";
import { ChevronRight, FileText, ListFilter, Shapes } from "lucide-react";
import { PageHeader, primaryButton } from "../kit";
import { UpdateNotice } from "../shell/UpdateNotice";

const PAGES = [
  { to: "/categories", label: "Categories", icon: Shapes },
  { to: "/rules", label: "Rules", icon: ListFilter },
  { to: "/statements", label: "Statements", icon: FileText },
];

/** At phone width the tab bar has room for four tabs; the rest of the app lives here. */
export function More({ onImport }: { onImport: () => void }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader title="More" />
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
        <ul aria-label="Pages" className="mt-2 overflow-hidden rounded-[10px] shadow-[inset_0_0_0_1px_var(--line)]">
          {PAGES.map(({ to, label, icon: Icon }) => (
            <li key={to} className="[&:not(:first-child)]:border-t [&:not(:first-child)]:border-line">
              <Link to={to} className="flex h-12 items-center gap-3 px-4 text-[14px] font-medium text-sheet-ink transition-colors duration-150 hover:bg-black/[.03]">
                <Icon size={17} strokeWidth={1.75} aria-hidden className="text-sheet-muted" />
                <span className="mr-auto">{label}</span>
                <ChevronRight size={15} aria-hidden className="text-sheet-faint" />
              </Link>
            </li>
          ))}
        </ul>
        <button onClick={onImport} className={`${primaryButton} mt-5 w-full py-2.5`}>Import statement</button>
        <p className="mt-2 text-center text-xs text-sheet-muted">A PDF or CSV from Bank of America or Robinhood.</p>
        <div className="mt-6 [&:empty]:hidden">
          <UpdateNotice />
        </div>
      </div>
    </div>
  );
}
