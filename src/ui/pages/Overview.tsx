import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { formatCents } from "@/core/money";
import { categoryTotals, dailyTotals, daysIn, hasIncome, monthIncome, monthsWithData, paceSeries, pickOverviewMonth, prevMonth } from "@/core/stats";
import { listCategories, recentTxns, spendRows, splitRows, type TxnRow } from "@/db/repo";
import { applyShare, peopleSummary, type PersonSummary, type ShareMode } from "@/core/split";
import { ChevronLeft, ChevronRight, Users } from "lucide-react";
import { useShareMode } from "../shareMode";
import { CategoryIcon } from "../categoryIcon";
import { PaceChart } from "../charts/PaceChart";
import { useData, useQuery } from "../data";

const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthLong = (m: string) => MONTH_LONG[Number(m.slice(5, 7)) - 1];
const monthShort = (m: string) => monthLong(m).slice(0, 3);
const dayLabel = (iso: string) => `${monthShort(iso)} ${Number(iso.slice(8, 10))}`;
const dollars = (c: number) => formatCents(Math.round(c / 100) * 100).replace(/\.00$/, "");
const reduceMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Counts the hero number up once when the screen opens. */
function useCountUp(target: number, key: string) {
  const [shown, setShown] = useState(target);
  const first = useRef(true);
  useEffect(() => {
    if (!first.current || reduceMotion() || typeof requestAnimationFrame === "undefined" || import.meta.env.MODE === "test") {
      setShown(target);
      return;
    }
    first.current = false;
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / 1300);
      setShown(Math.round(target * (1 - Math.pow(1 - p, 4))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, key]);
  return shown;
}

const SHOWN_MONTHS = 4;

/** Four months at a time; the arrows step one month and the four slide along only when the pick leaves them. */
export function MonthSwitch({ months, value, onChange, thisYear }: { months: string[]; value: string; onChange: (m: string) => void; thisYear: number }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [start, setStart] = useState(() => Math.max(0, months.length - SHOWN_MONTHS));
  const at = months.indexOf(value);
  let first = Math.min(start, Math.max(0, months.length - SHOWN_MONTHS));
  if (at >= 0 && at < first) first = at;
  if (at >= first + SHOWN_MONTHS) first = at - SHOWN_MONTHS + 1;
  if (first !== start) setStart(first);
  const visible = months.slice(first, first + SHOWN_MONTHS);
  const label = (m: string) => (Number(m.slice(0, 4)) === thisYear ? monthShort(m) : `${monthShort(m)} \u2019${m.slice(2, 4)}`);
  // Step from the last month asked for, so quick clicks add up before the page catches up.
  const asked = useRef(value);
  const seen = useRef(value);
  if (seen.current !== value) asked.current = seen.current = value;
  const step = (d: -1 | 1) => {
    const from = months.indexOf(asked.current);
    const next = months[from + d];
    if (from >= 0 && next) onChange((asked.current = next));
  };
  const arrow = "grid h-7 w-6 place-items-center rounded-md text-sheet-muted transition-colors duration-200 hover:text-sheet-ink disabled:pointer-events-none disabled:opacity-30";
  const [pill, setPill] = useState<{ left: number; width: number }>();
  useLayoutEffect(() => {
    const measure = () => {
      const el = wrap.current?.querySelector<HTMLButtonElement>(`[data-month="${value}"]`);
      if (el) setPill({ left: el.offsetLeft, width: el.offsetWidth });
    };
    measure();
    // Button widths change once the web font arrives (late in the Mac app), and on any later resize.
    let live = true;
    document.fonts?.ready.then(() => live && measure());
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    if (wrap.current) ro?.observe(wrap.current);
    return () => {
      live = false;
      ro?.disconnect();
    };
  }, [value, visible.join()]);
  const group = (
    <div ref={wrap} role="radiogroup" aria-label="Month" className="relative flex rounded-[9px] bg-[#EFEEEB] p-[3px] text-[12.5px]">
      {pill && (
        <span
          aria-hidden
          data-pill
          className="absolute top-[3px] bottom-[3px] rounded-md bg-[#FFFFFF] shadow-[0_1px_2px_rgba(0,0,0,.08),0_0_0_.5px_rgba(0,0,0,.07)] transition-[left,width] duration-[450ms] ease-[var(--ease)]"
          style={pill}
        />
      )}
      {visible.map((m) => (
        <button
          key={m}
          data-month={m}
          role="radio"
          aria-checked={m === value}
          onClick={() => onChange(m)}
          className={`relative z-10 px-3.5 py-[5px] font-medium transition-colors duration-300 ${m === value ? "text-ink" : "text-sheet-muted hover:text-sheet-ink"}`}
        >
          {label(m)}
        </button>
      ))}
    </div>
  );
  if (months.length < 2) return group;
  return (
    <div className="flex items-center gap-1">
      <button type="button" aria-label="Earlier month" title="Earlier month" disabled={at <= 0} onClick={() => step(-1)} className={arrow}>
        <ChevronLeft size={16} strokeWidth={1.75} aria-hidden />
      </button>
      {group}
      <button type="button" aria-label="Later month" title="Later month" disabled={at < 0 || at >= months.length - 1} onClick={() => step(1)} className={arrow}>
        <ChevronRight size={16} strokeWidth={1.75} aria-hidden />
      </button>
    </div>
  );
}

function ShareSwitch({ value, onChange }: { value: ShareMode; onChange: (m: ShareMode) => void }) {
  return (
    <div role="radiogroup" aria-label="Amounts" className="flex rounded-[9px] bg-[#EFEEEB] p-[3px] text-xs">
      {([["mine", "My share"], ["full", "Full amount"]] as const).map(([m, label]) => (
        <button
          key={m}
          role="radio"
          aria-checked={value === m}
          onClick={() => onChange(m)}
          className={`rounded-md px-3 py-1 font-medium transition-colors duration-200 ${
            value === m ? "bg-white text-ink shadow-[0_1px_2px_rgba(0,0,0,.08),0_0_0_.5px_rgba(0,0,0,.07)]" : "text-sheet-muted hover:text-sheet-ink"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** One line per person I split with this month, or who still owes (or is owed) money. */
function SplitWith({ people, month }: { people: PersonSummary[]; month: string }) {
  if (people.length === 0) return null;
  return (
    <section aria-label="Split with" className="mt-[18px] rounded-[10px] px-4 py-1 shadow-[inset_0_0_0_1px_#E9E8E5]">
      {people.map((p) => (
        <Link
          key={p.personId}
          to={`/transactions?month=${month}`}
          className="grid h-[52px] grid-cols-[28px_minmax(0,1fr)_auto_auto_auto] items-center gap-7 text-[13px] @max-[640px]:grid-cols-[28px_minmax(0,1fr)_auto] @max-[640px]:gap-3 [&:not(:first-child)]:border-t [&:not(:first-child)]:border-line"
        >
          <span aria-hidden className="grid size-7 place-items-center rounded-full bg-[#EEF1FB] text-[#3B5BDB]">
            <Users size={14} strokeWidth={2} />
          </span>
          <span className="truncate">
            <b className="font-bold">Split with {p.name}</b>
            <span className="text-sheet-muted @max-[640px]:hidden">
              {" "}· {p.monthCount} {p.monthCount === 1 ? "transaction" : "transactions"} in {monthLong(month)}
            </span>
          </span>
          <span className="whitespace-nowrap text-sheet-muted @max-[640px]:hidden">
            Together <b className="num text-sheet-ink">{formatCents(p.togetherCents)}</b>
          </span>
          <span className="whitespace-nowrap text-sheet-muted @max-[640px]:hidden">
            {p.name}’s part <b className="num text-sheet-ink">{formatCents(p.theirPartCents)}</b>
          </span>
          {p.owesCents > 0 ? (
            <span className="num whitespace-nowrap rounded-md bg-[#FCEDEC] px-2.5 py-1 font-bold text-[#B8322E]">Owes you {formatCents(p.owesCents)}</span>
          ) : p.owesCents < 0 ? (
            <span className="num whitespace-nowrap rounded-md bg-[#F1F0EE] px-2.5 py-1 font-bold text-sheet-ink">You owe {formatCents(-p.owesCents)}</span>
          ) : (
            <span className="text-sheet-muted">Settled</span>
          )}
        </Link>
      ))}
    </section>
  );
}

function Delta({ cents }: { cents: number | null }) {
  if (cents === null) return <span />;
  if (Math.abs(cents) < 100) return <span className="num text-right text-xs text-sheet-faint">Same</span>;
  return (
    <span className="num text-right text-xs font-bold" style={{ color: cents > 0 ? "var(--over)" : "var(--under)" }}>
      {cents > 0 ? "+" : "−"}
      {dollars(Math.abs(cents))}
    </span>
  );
}

function RecentList({ rows, total }: { rows: TxnRow[]; total: number }) {
  let lastDay = "";
  return (
    <section className="min-w-0">
      <h2 className="mb-2 flex justify-between text-sm font-bold text-sheet-ink">
        Recent
        <Link to="/transactions" className="font-medium text-sheet-faint hover:text-sheet-ink">
          All {total}
        </Link>
      </h2>
      <ul>
        {rows.map((t) => {
          const header = t.txnDate !== lastDay ? dayLabel(t.txnDate) : null;
          lastDay = t.txnDate;
          return (
            <li key={t.id}>
              {header && <div className="mt-1.5 mb-0.5 text-[11.5px] text-sheet-faint">{header}</div>}
              <Link
                to={`/transactions?txn=${t.id}`}
                className="-mx-2 grid h-[34px] rounded-md grid-cols-[24px_1fr_auto_72px] items-center gap-2.5 px-2 text-[13px] font-medium whitespace-nowrap transition-colors duration-200 hover:bg-black/[.04]"
              >
                <span className="grid size-6 place-items-center rounded-full bg-[#F1F0EE] text-[11px] font-bold text-[#5F6166] shadow-[inset_0_0_0_.5px_rgba(0,0,0,.06)]">
                  {t.merchant.charAt(0)}
                </span>
                <span className={`truncate ${t.excluded && t.kind !== "income" ? "text-sheet-faint line-through" : ""}`}>{t.merchant}</span>
                <span className="text-[11.5px] text-sheet-muted">{t.kind === "income" ? "Income" : t.excluded ? "Excluded" : t.categoryName ?? "Uncategorized"}</span>
                <span className={`num text-right font-bold ${t.kind === "income" ? "text-income" : ""}`}>{t.amountCents < 0 ? `+${formatCents(-t.amountCents)}` : formatCents(t.amountCents)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function Overview({ onImport }: { onImport: () => void }) {
  const { today } = useData();
  const [params, setParams] = useSearchParams();
  const raw = useQuery(spendRows, []);
  const splits = useQuery(splitRows, []);
  const [mode, setMode] = useShareMode();
  const hasSplits = !!raw?.some((r) => (r.splitWays ?? 1) > 1);
  const spend = raw ? applyShare(raw, mode) : undefined;
  const cats = useQuery(listCategories, []);
  const view = spend ? pickOverviewMonth(spend, today, params.get("month") ?? undefined) : undefined;
  const month = view?.month ?? "";
  const recent = useQuery((db) => (month ? recentTxns(db, month, 6) : Promise.resolve([])), [month]);
  const totalCount = useQuery(async (db) => (await db.all<{ n: number }>("SELECT count(*) n FROM txns"))[0].n, []);

  const pace = view && spend ? paceSeries(spend, view.month, view.asOf) : null;
  const total = pace?.current[pace.current.length - 1] ?? 0;
  const shown = useCountUp(total, month);
  const [barsIn, setBarsIn] = useState(reduceMotion());
  useEffect(() => {
    const t = setTimeout(() => setBarsIn(true), 500);
    return () => clearTimeout(t);
  }, []);

  if (!view || !spend || !raw || !pace) return null;

  const asOfDay = Number(view.asOf.slice(8, 10));
  const prev = prevMonth(view.month);
  const prevAtDay = pace.previous ? pace.previous[Math.min(asOfDay, pace.previous.length) - 1] : null;
  const diff = prevAtDay === null ? null : total - prevAtDay;
  const byCat = categoryTotals(spend, view.month, view.asOf);
  const topCat = Math.max(1, ...byCat.map((c) => c.cents));
  const catName = (id: number | null) => cats?.find((c) => c.id === id)?.name ?? null;
  const months = monthsWithData(spend);
  const dataThrough = !view.isComplete && view.asOf < today;

  const [whole, cents] = formatCents(shown).split(".");
  // All money received this month so far: a paycheck after the last purchase still counts.
  const income = hasIncome(spend) ? monthIncome(spend, view.month, `${view.month}-${daysIn(view.month)}`) : null;
  const net = income === null ? null : income - total;
  const fullTotal = paceSeries(raw, view.month, view.asOf).current.at(-1) ?? 0;
  const sharing = mode === "mine" && fullTotal !== total;
  const people = splits ? peopleSummary(splits, view.month) : [];

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div data-tauri-drag-region className="flex min-h-[54px] shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-7 py-2 @max-[560px]:px-4">
        <MonthSwitch months={months} value={view.month} onChange={(m) => setParams({ month: m })} thisYear={Number(today.slice(0, 4))} />
        <div className="flex items-center gap-3">
        {hasSplits && <ShareSwitch value={mode} onChange={setMode} />}
        <button
          onClick={onImport}
          className="rounded-md bg-[#1B1C1F] px-3.5 py-[7px] text-[12.5px] font-bold whitespace-nowrap text-sheet shadow-[inset_0_1px_0_rgba(255,255,255,.12)] transition-transform duration-200 active:scale-[.97]"
        >
          Import statement
        </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-[30px] pt-3.5 pb-6 @max-[560px]:px-4">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-end gap-x-10 gap-y-3">
            <h1 className="num whitespace-nowrap text-[64px] leading-none @max-[560px]:text-[52px] font-medium tracking-[-.04em] text-[#1B1C1F]">
              {whole}
              <small className="text-[30px] font-medium tracking-[-.02em] text-[#A3A4A8]">.{cents}</small>
            </h1>
            {income !== null && (
              <div className="flex gap-8 pb-1">
                <div role="group" aria-label="Income">
                  <div className="text-xs text-sheet-muted">Income</div>
                  <div className={`num mt-1 whitespace-nowrap text-[22px] leading-none font-medium tracking-[-.02em] ${income > 0 ? "text-income" : "text-sheet-muted"}`}>{formatCents(income)}</div>
                </div>
                <div role="group" aria-label="Net">
                  <div className="text-xs text-sheet-muted">Net</div>
                  <div className="num mt-1 whitespace-nowrap text-[22px] leading-none font-medium tracking-[-.02em]" style={{ color: net! >= 0 ? "var(--under)" : "var(--over)" }}>
                    {net! >= 0 ? "+" : "−"}
                    {formatCents(Math.abs(net!))}
                  </div>
                </div>
              </div>
            )}
            </div>
            <p className="mt-3 text-sm text-sheet-muted">
              {sharing
                ? view.isComplete ? `Your share in ${monthLong(view.month)}` : `Your share so far in ${monthLong(view.month)}`
                : view.isComplete ? `Spent in ${monthLong(view.month)}` : `Spent so far in ${monthLong(view.month)}`}
              {diff === null && <>. <span>Import two or more months to compare.</span></>}
              {sharing ? <> · Full amount {formatCents(fullTotal)}</> : dataThrough && <> · Data through {dayLabel(view.asOf)}</>}
            </p>
          </div>
          <div className="flex gap-4 pb-2 text-xs text-sheet-muted">
            <span className="flex items-center gap-1.5">
              <i className="inline-block h-[1.75px] w-3.5 bg-[#1B1C1F]" />
              {monthShort(view.month)}
            </span>
            {pace.previous && (
              <span className="flex items-center gap-1.5">
                <i className="inline-block h-0.5 w-3.5 bg-[repeating-linear-gradient(90deg,#B5B4B0_0_3px,transparent_3px_6px)]" />
                {monthShort(prev)}
              </span>
            )}
          </div>
        </div>

        <div className="mt-4">
          <PaceChart
            key={view.month}
            month={view.month}
            asOfDay={asOfDay}
            showToday={!view.isComplete}
            current={pace.current}
            previous={pace.previous}
            daily={dailyTotals(spend, view.month, view.asOf)}
            currentName={monthShort(view.month)}
            previousName={monthShort(prev)}
          />
        </div>

        <SplitWith people={people} month={view.month} />

        <div className="relative mt-[22px] grid grid-cols-[1fr_1.05fr] gap-7 border-t border-line pt-[18px] @max-[640px]:grid-cols-1">
          <section className="min-w-0">
            <h2 className="mb-2 flex justify-between text-sm font-bold text-sheet-ink">
              By category
              <span className="font-medium text-sheet-faint">{pace.previous ? `vs. ${monthShort(prev)} ${view.isComplete ? "" : `1–${asOfDay}`}` : ""}</span>
            </h2>
            <ul aria-label="By category">
              {byCat.map((c) => (
                <li key={c.categoryId ?? "none"}>
                  <Link
                    to={`/transactions?month=${view.month}&category=${c.categoryId ?? "none"}`}
                    className="-mx-2 grid h-12 rounded-md grid-cols-[28px_minmax(0,1fr)_64px_52px] items-center gap-3 px-2 text-[13px] font-medium transition-colors duration-200 hover:bg-black/[.04]"
                  >
                    <CategoryIcon name={catName(c.categoryId)} decorative />
                    <span className="flex min-w-0 flex-col gap-1">
                      <span className="truncate leading-[1.25] text-sheet-ink">{catName(c.categoryId) ?? "Uncategorized"}</span>
                      <span className="h-[3px] overflow-hidden rounded-full bg-track">
                        <span className="cat-fill block h-full rounded-full bg-[#1B1C1F]" style={{ width: barsIn ? `${(Math.max(0, c.cents) / topCat) * 100}%` : 0 }} />
                      </span>
                    </span>
                    <span className="num text-right font-bold">{dollars(c.cents)}</span>
                    <Delta cents={c.deltaVsPrevSameDay} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
          <RecentList rows={recent ?? []} total={totalCount ?? 0} />
        </div>
      </div>
    </div>
  );
}
