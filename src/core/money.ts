/** "$1,234.56" → 123456; "(12.00)", "12.00 CR", "-12.00" → -1200. */
export function parseAmount(s: string): number {
  let t = s.trim().toUpperCase();
  let neg = false;
  if (/^\(.*\)$/.test(t)) {
    neg = true;
    t = t.slice(1, -1);
  }
  if (/\s*CR$/.test(t)) {
    neg = true;
    t = t.replace(/\s*CR$/, "");
  }
  if (t.startsWith("-")) {
    neg = !neg;
    t = t.slice(1);
  }
  t = t.replace(/^\$/, "").replace(/,/g, "").trim();
  if (t.startsWith("-")) {
    neg = !neg;
    t = t.slice(1);
  }
  if (!/^\d+(\.\d{1,2})?$/.test(t)) throw new Error(`Not an amount: "${s}"`);
  const [whole, frac = ""] = t.split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return neg ? -cents : cents;
}

export function formatCents(c: number): string {
  const s = (Math.abs(c) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${c < 0 ? "-" : ""}$${s}`;
}
