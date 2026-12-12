const PROCESSOR_PREFIX = /^(SQ|TST|SP|PY|PAYPAL|DD|IC|SQU)\s*\*\s*/;
const STATES = new Set(
  "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split(" "),
);
const ALIASES: Array<[RegExp, string]> = [
  [/^UBER EATS\b/, "Uber Eats"],
  [/^UBER\b/, "Uber"],
  [/^(AMZN|AMAZON)\b/, "Amazon"],
  [/^(WHOLEFDS|WHOLE FOODS)\b/, "Whole Foods"],
  [/^LYFT\b/, "Lyft"],
  [/^DOORDASH\b/, "DoorDash"],
  [/^APPLE\.COM\/BILL\b/, "Apple"],
  [/^NETFLIX\b/, "Netflix"],
  [/^SPOTIFY\b/, "Spotify"],
];

const stripPrefix = (raw: string) => raw.toUpperCase().trim().replace(PROCESSOR_PREFIX, "");
const flat = (s: string) => s.replace(/\*/g, " ").replace(/\s+/g, " ").trim();

/** Drop store numbers, reference codes, URLs, "PENDING", and a trailing "CITY ST". */
function coreWords(s: string): string[] {
  const words = s
    .split(/\s+/)
    .filter((w) => w && !/\d/.test(w) && !w.includes(".") && !w.startsWith("#") && w !== "PENDING");
  if (words.length >= 2 && STATES.has(words[words.length - 1])) {
    words.pop();
    if (words.length >= 3) words.pop(); // city
  }
  return words;
}

/** "COMCAST-XFINITY" → "Comcast-Xfinity"; "JOE'S" → "Joe's". */
const titleCase = (w: string) => w.toLowerCase().replace(/(^|-)(\p{L})/gu, (_, a, b) => a + b.toUpperCase());

// Bank of America checking shapes: "PURCHASE 1028 <merchant> …" / "CHECKCARD 1104 <merchant> …",
// ACH "<company> DES:<what> ID:… INDN:… CO ID:… PPD", and "Zelle payment from <name> Conf# …".
const BANK_CARD = /^(PURCHASE|CHECKCARD)\s+\d{4}\s+/;
const ACH = /^(.+?)\s+DES:/;
const ZELLE = /^ZELLE PAYMENT (FROM|TO) (.+?)(\s+CONF#.*)?$/;

/** Display name for a statement description, e.g. "SQ *HAPPY LEMON" → "Happy Lemon". */
export function normalizeMerchant(raw: string): string {
  const u = raw.toUpperCase().trim();
  const zelle = u.match(ZELLE);
  if (zelle) return `Zelle ${zelle[1].toLowerCase()} ${zelle[2].split(/\s+/).map(titleCase).join(" ")}`;
  const up = stripPrefix(u.match(ACH)?.[1] ?? u.replace(BANK_CARD, ""));
  const f = flat(up);
  for (const [re, name] of ALIASES) if (re.test(f)) return name;
  const words = coreWords(up.split("*")[0]);
  return words.length ? words.map(titleCase).join(" ") : titleCase(raw.trim());
}

/**
 * Stable key for a merchant: same merchant, different store number, spacing or BoA
 * reference → same key. It is also the pattern an "Always" rule saves, so it keeps
 * only what repeats from one charge to the next.
 */
export function descriptionKey(raw: string): string {
  const u = raw.toUpperCase().trim();
  const base = u.match(ACH)?.[1] ?? u.replace(BANK_CARD, "");
  const words = coreWords(flat(stripPrefix(base))).filter((w) => w !== "-");
  return words.length ? words.join(" ") : flat(u);
}

/** Uppercase, '*' as a space, single spaces: the form rules are matched against. */
export const matchForm = (s: string) => flat(s.toUpperCase());

/**
 * The text an "Always" rule saves for a transaction: the longest start of its merchant key
 * that appears word for word in the description, so the next charge there matches too
 * (the key itself skips store numbers, which differ from charge to charge).
 */
export function rulePattern(raw: string): string {
  const words = descriptionKey(raw).split(" ");
  const hay = matchForm(raw);
  for (let n = words.length; n > 0; n--) {
    const p = words.slice(0, n).join(" ");
    if (hay.includes(matchForm(p))) return p;
  }
  return descriptionKey(raw);
}
