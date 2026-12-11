import { useState } from "react";
import { formatCents } from "@/core/money";

const W = 760;
const H = 200;
const TOP = 12;

export interface PaceChartProps {
  month: string; // YYYY-MM
  /** Day of the month the current line stops at (1-based). */
  asOfDay: number;
  /** Show the "Today" mark (only while the month is still running). */
  showToday: boolean;
  current: number[];
  previous: number[] | null;
  daily: Array<number | null>;
  currentName: string; // "Dec"
  previousName: string; // "Nov"
}

const monthNum = (m: string) => Number(m.slice(5, 7));

/** Cumulative spending this month (solid) against last month (dashed), with one thin bar per day underneath. */
export function PaceChart({ month, asOfDay, showToday, current, previous, daily, currentName, previousName }: PaceChartProps) {
  const days = daily.length;
  const x = (i: number) => (days === 1 ? 0 : (i / (days - 1)) * W);
  const max = Math.max(1, ...current, ...(previous ?? [])) * 1.08;
  const y = (v: number) => H - TOP - (Math.max(0, v) / max) * (H - TOP * 2) + TOP;
  const pts = (vs: number[]) => vs.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");

  const prevTrim = previous?.slice(0, days) ?? null;
  const last = current.length - 1;
  const lastX = (x(last) / W) * 100;
  const lastY = (y(current[last] ?? 0) / H) * 100;
  const prevAtLast = previous ? previous[Math.min(last, previous.length - 1)] : null;
  const ahead = prevAtLast !== null && (current[last] ?? 0) > prevAtLast;
  const maxDaily = Math.max(1, ...daily.map((d) => d ?? 0));

  const [hover, setHover] = useState<number | null>(null);
  const pct = (i: number) => (days === 1 ? 0 : (i / (days - 1)) * 100);
  const m = monthNum(month);
  const midDay = 15;
  const todayPct = pct(asOfDay - 1);
  const showMid = !showToday || Math.abs(todayPct - pct(midDay - 1)) > 8;

  const tip = (() => {
    if (hover === null) return null;
    if (hover < current.length) {
      return `${currentName} ${hover + 1}   ${formatCents(current[hover])} so far · ${formatCents(daily[hover] ?? 0)} that day`;
    }
    if (previous && hover < previous.length) return `${previousName} ${hover + 1}   ${formatCents(previous[hover])} so far`;
    return null;
  })();

  return (
    <div
      className="pace relative rounded-xl px-[18px] pt-[18px] pb-3.5"
      style={{
        background: "var(--panel)",
        boxShadow: "inset 0 1px 0 rgba(0,0,0,.05), inset 0 0 0 .5px rgba(0,0,0,.05)",
      }}
    >
      <div
        className="relative"
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setHover(Math.round(((e.clientX - r.left) / r.width) * (days - 1)));
        }}
        onMouseLeave={() => setHover(null)}
      >
        {/* Exactly the chart's height: the dot and gap marker are placed in % of this box. */}
        <div className="relative h-[184px]">
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-full w-full overflow-visible" role="img" aria-label={`Spending so far in ${currentName} compared with ${previousName}`}>
            <defs>
              <linearGradient id="pace-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#1B1C1F" stopOpacity=".06" />
                <stop offset="1" stopColor="#1B1C1F" stopOpacity="0" />
              </linearGradient>
              {/* Reveals the line left to right. A pathLength dash would be simpler, but WebKit measures it wrongly with non-scaling strokes and the line stops short. */}
              <clipPath id="pace-reveal">
                <rect className="pace-reveal" x="-4" y="-4" width={W + 8} height={H + 8} />
              </clipPath>
            </defs>
            {[0.25, 0.5, 0.75].map((f) => (
              <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} stroke="#ECEBE8" strokeDasharray="1 5" vectorEffect="non-scaling-stroke" />
            ))}
            <line x1="0" x2={W} y1={H - 0.5} y2={H - 0.5} stroke="#FFFFFF" vectorEffect="non-scaling-stroke" />
            {prevTrim && (
              <polyline data-series="previous" points={pts(prevTrim)} fill="none" stroke="#B5B4B0" strokeWidth="1.25" strokeDasharray="3 3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            )}
            {current.length > 1 && (
              <polygon className="pace-fade" points={`${x(0)},${H} ${pts(current)} ${x(last)},${H}`} fill="url(#pace-fill)" />
            )}
            <polyline data-series="current" clipPath="url(#pace-reveal)" points={pts(current)} fill="none" stroke="#1B1C1F" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>

          {/* The gap to last month at the same day, and the current dot: HTML so they stay round under the stretched SVG. */}
          {prevAtLast !== null && (
            <span
              aria-hidden
              data-mark="gap"
              className="pace-pop absolute w-[1.25px]"
              style={{
                left: `${lastX}%`,
                top: `${(Math.min(y(prevAtLast), y(current[last] ?? 0)) / H) * 100}%`,
                height: `${(Math.abs(y(prevAtLast) - y(current[last] ?? 0)) / H) * 100}%`,
                background: ahead ? "var(--over)" : "var(--under)",
              }}
            />
          )}
          <span aria-hidden data-mark="dot" className="pace-pop absolute size-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#1B1C1F] ring-[3px] ring-[var(--panel)]" style={{ left: `${lastX}%`, top: `${lastY}%` }} />
        </div>

        {hover !== null && (
          <>
            <span aria-hidden className="pointer-events-none absolute top-0 h-[232px] w-px bg-black/15" style={{ left: `${pct(hover)}%` }} />
            {tip && (
              <span
                className="pointer-events-none absolute -top-2 -translate-x-1/2 whitespace-pre rounded-md bg-[#F1F0EE] px-2.5 py-1.5 text-xs text-sheet-ink shadow-[0_0_0_.5px_rgba(0,0,0,.08),0_8px_20px_-6px_rgba(0,0,0,.18)]"
                style={{ left: `clamp(90px, ${pct(hover)}%, calc(100% - 90px))` }}
              >
                {tip}
              </span>
            )}
          </>
        )}

        <div aria-hidden className="relative mt-2 h-7">
          {daily.map((v, i) =>
            v === null ? (
              <i key={i} className="absolute bottom-0 size-[3px] -ml-[1.5px] rounded-full bg-black/[.12]" style={{ left: `${pct(i)}%` }} />
            ) : (
              <i
                key={i}
                className="pace-bar absolute bottom-0 -ml-[2px] w-1 rounded-t-[2px] rounded-b-[1px] transition-colors duration-200"
                style={{
                  left: `${pct(i)}%`,
                  height: 4 + (24 * Math.max(0, v)) / maxDaily,
                  animationDelay: `${0.5 + i * 0.035}s`,
                  background: hover === i ? "#1B1C1F" : i === asOfDay - 1 ? "rgba(27,28,31,.9)" : "rgba(27,28,31,.22)",
                }}
              />
            ),
          )}
        </div>
      </div>

      <div className="num relative mt-2.5 h-3.5 text-[11px] font-medium tracking-[.01em] text-sheet-faint">
        <span className="absolute left-0">{m}/1</span>
        {showToday && (
          <span className="absolute -translate-x-1/2 text-sheet-muted" style={{ left: `${todayPct}%` }}>
            Today
          </span>
        )}
        {showMid && (
          <span className="absolute -translate-x-1/2" style={{ left: `${pct(midDay - 1)}%` }}>
            {m}/{midDay}
          </span>
        )}
        <span className="absolute right-0">
          {m}/{days}
        </span>
      </div>
    </div>
  );
}
