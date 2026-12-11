import { formatCents } from "@/core/money";

const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The last few months of one category; the shown month is bright. */
export function MonthBars({ months, current }: { months: Array<{ month: string; cents: number }>; current: string }) {
  const max = Math.max(1, ...months.map((m) => m.cents));
  return (
    <div>
      <div className="flex h-24 items-end gap-3">
        {months.map((m) => (
          <div key={m.month} className="flex h-full flex-1 flex-col justify-end" title={`${SHORT[Number(m.month.slice(5, 7)) - 1]} ${formatCents(m.cents)}`}>
            <div className="rounded-t-[2px] transition-[height] duration-500" style={{ height: `${Math.max(2, (Math.max(0, m.cents) / max) * 100)}%`, background: m.month === current ? "#F4F4F5" : "rgba(255,255,255,.18)" }} />
          </div>
        ))}
      </div>
      <div aria-hidden className="mt-1.5 flex gap-3 text-[11px] text-sheet-faint">
        {months.map((m) => (
          <span key={m.month} className={`flex-1 text-center ${m.month === current ? "text-sheet-ink" : ""}`}>{SHORT[Number(m.month.slice(5, 7)) - 1]}</span>
        ))}
      </div>
    </div>
  );
}
