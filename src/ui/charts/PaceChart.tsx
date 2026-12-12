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

/** Empty day, then four steps from light to dark. */
const DAY_SHADES = ["rgba(27,28,31,.07)", "#D4D3CF", "#A3A29E", "#6B6A67", "#1B1C1F"];

/** Fine paper grain: SVG noise at low alpha, tiled. */
const GRAIN =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .05 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";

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
  const maxDaily = Math.max(1, ...daily.map((d) => d ?? 0));

  const [hover, setHover] = useState<number | null>(null);
  const pct = (i: number) => (days === 1 ? 0 : (i / (days - 1)) * 100);
  const m = monthNum(month);
  const midDay = 15;
  const todayPct = pct(asOfDay - 1);
  const showMid = !showToday || Math.abs(todayPct - pct(midDay - 1)) > 8;

  // Each line of the tip names its own month and wears its line's look, so it is clear which month a number belongs to.
  const Swatch = ({ dashed }: { dashed?: boolean }) => (
    <span aria-hidden className={`inline-block w-3.5 shrink-0 border-t-2 ${dashed ? "border-dashed border-[#A9A8A4]" : "border-[#1B1C1F]"}`} />
  );
  const tip = (() => {
    if (hover === null) return null;
    const day = hover + 1;
    const mine = hover < current.length;
    const prev = previous && hover < previous.length ? previous[hover] : null;
    if (!mine && prev === null) return null;
    return (
      <>
        <span className="flex items-center gap-2">
          <Swatch />
          <span className="w-[46px] text-sheet-muted">{currentName} {day}</span>
          {mine ? (
            <span>
              <b className="num font-bold">{formatCents(current[hover])}</b> so far
              <span className="text-sheet-muted"> · {formatCents(daily[hover] ?? 0)} that day</span>
            </span>
          ) : (
            <span className="text-sheet-muted">Not yet</span>
          )}
        </span>
        {prev !== null && (
          <span className="mt-1 flex items-center gap-2">
            <Swatch dashed />
            <span className="w-[46px] text-sheet-muted">{previousName} {day}</span>
            <span><b className="num font-bold">{formatCents(prev)}</b> so far</span>
          </span>
        )}
      </>
    );
  })();

  return (
    <div
      className="pace relative rounded-xl px-[18px] pt-[18px] pb-3.5"
      style={{
        // The sidebar's frosted colours (periwinkle, mint, lilac on blue-grey), with a fine grain over them.
        background: `${GRAIN}, radial-gradient(60% 120% at 25% 15%, rgba(205,214,255,.2), transparent 65%), radial-gradient(50% 120% at 5% 100%, rgba(214,238,229,.15), transparent 65%), radial-gradient(45% 110% at 100% 30%, rgba(244,233,247,.2), transparent 60%), #F4F5F8`,
        boxShadow: "inset 0 0 0 .5px rgba(0,0,0,.07)",
      }}
    >
      <div
        className="relative"
        style={{ marginInline: `${50 / days}%` }}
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
                <stop offset="0" stopColor="#1B1C1F" stopOpacity=".08" />
                <stop offset="1" stopColor="#1B1C1F" stopOpacity="0" />
              </linearGradient>
              {/* Reveals the line left to right. A pathLength dash would be simpler, but WebKit measures it wrongly with non-scaling strokes and the line stops short. */}
              <clipPath id="pace-reveal">
                <rect className="pace-reveal" x="-4" y="-4" width={W + 8} height={H + 8} />
              </clipPath>
            </defs>
            {[0.25, 0.5, 0.75].map((f) => (
              <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} stroke="rgba(27,28,31,.09)" vectorEffect="non-scaling-stroke" />
            ))}
            <line x1="0" x2={W} y1={H - 0.5} y2={H - 0.5} stroke="rgba(27,28,31,.2)" vectorEffect="non-scaling-stroke" />
            {prevTrim && (
              <polyline data-series="previous" points={pts(prevTrim)} fill="none" stroke="#B5B4B0" strokeWidth="1.25" strokeDasharray="3 3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            )}
            {current.length > 1 && (
              <polygon className="pace-fade" points={`${x(0)},${H} ${pts(current)} ${x(last)},${H}`} fill="url(#pace-fill)" />
            )}
            <polyline data-series="current" clipPath="url(#pace-reveal)" points={pts(current)} fill="none" stroke="#1B1C1F" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>

          {/* The current dot: HTML so it stays round under the stretched SVG. */}
          <span aria-hidden data-mark="dot" className="pace-pop absolute size-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#1B1C1F] ring-[3px] ring-[#F4F5F8]" style={{ left: `${lastX}%`, top: `${lastY}%` }} />
        </div>

        {hover !== null && (
          <>
            <span aria-hidden className="pointer-events-none absolute top-0 h-[232px] w-px bg-black/15" style={{ left: `${pct(hover)}%` }} />
            {tip && (
              <span
                className="pointer-events-none absolute -top-2 -translate-x-1/2 flex flex-col whitespace-nowrap rounded-[4px] border border-black/10 bg-white px-2.5 py-1.5 text-xs text-sheet-ink"
                style={{ left: `clamp(120px, ${pct(hover)}%, calc(100% - 120px))` }}
              >
                {tip}
              </span>
            )}
          </>
        )}

        {/* One square per day, darker the more was spent (like a contribution graph). */}
        <div aria-hidden className="relative mt-3 h-3.5">
          {daily.map((v, i) => {
            const level = v === null ? -1 : v <= 0 ? 0 : Math.min(4, Math.ceil((v / maxDaily) * 4));
            return (
              <i
                key={i}
                data-level={level}
                className="pace-day absolute top-0 h-full -translate-x-1/2 rounded-[3px]"
                style={{
                  left: `${pct(i)}%`,
                  width: `calc(${100 / days}% - 3px)`,
                  background: level < 0 ? "rgba(255,255,255,.55)" : DAY_SHADES[level],
                  boxShadow: level < 0 ? "inset 0 0 0 1px rgba(27,28,31,.14)" : hover === i ? "0 0 0 1.5px #fff, 0 0 0 2.5px #1B1C1F" : undefined,
                }}
              />
            );
          })}
        </div>
      </div>

      <div style={{ marginInline: `${50 / days}%` }} className="num relative mt-2.5 h-3.5 text-[11px] font-medium tracking-[.01em] text-sheet-faint">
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
