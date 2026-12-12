const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const valid = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};
export const dayNum = (isoDate: string) => Date.parse(`${isoDate}T00:00:00Z`) / 86_400_000;

/**
 * Parse a date printed on a statement. When the year is missing it comes from
 * the statement period (never today's year): the year that puts the date
 * closest to the period wins.
 */
export function parseStatementDate(s: string, period: { start: string; end: string }): string {
  const t = s.trim();
  let y: number | null = null;
  let m: number;
  let d: number;
  let mm: RegExpMatchArray | null;
  if ((mm = t.match(/^(\d{4})-(\d{2})-(\d{2})$/))) {
    [y, m, d] = [Number(mm[1]), Number(mm[2]), Number(mm[3])];
  } else if ((mm = t.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/))) {
    [m, d] = [Number(mm[1]), Number(mm[2])];
    if (mm[3]) y = mm[3].length === 2 ? 2000 + Number(mm[3]) : Number(mm[3]);
  } else if ((mm = t.match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?$/))) {
    m = MONTHS.indexOf(mm[1].toLowerCase()) + 1;
    d = Number(mm[2]);
    if (mm[3]) y = Number(mm[3]);
  } else {
    throw new Error(`Not a date: "${s}"`);
  }
  if (y !== null) {
    if (!valid(y, m, d)) throw new Error(`Not a date: "${s}"`);
    return iso(y, m, d);
  }
  const lo = dayNum(period.start);
  const hi = dayNum(period.end);
  const sy = Number(period.start.slice(0, 4));
  const ey = Number(period.end.slice(0, 4));
  let best: string | null = null;
  let bestGap = Infinity;
  for (let yy = sy - 1; yy <= ey + 1; yy++) {
    if (!valid(yy, m, d)) continue;
    const n = dayNum(iso(yy, m, d));
    const gap = n < lo ? lo - n : n > hi ? n - hi : 0;
    if (gap < bestGap) {
      bestGap = gap;
      best = iso(yy, m, d);
    }
  }
  if (!best) throw new Error(`Not a date: "${s}"`);
  return best;
}
