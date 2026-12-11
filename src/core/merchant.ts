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

const titleCase = (w: string) => w.charAt(0) + w.slice(1).toLowerCase();

/** Display name for a statement description, e.g. "SQ *HAPPY LEMON" → "Happy Lemon". */
export function normalizeMerchant(raw: string): string {
  const up = stripPrefix(raw);
  const f = flat(up);
  for (const [re, name] of ALIASES) if (re.test(f)) return name;
  const words = coreWords(up.split("*")[0]);
  return words.length ? words.map(titleCase).join(" ") : titleCase(raw.trim());
}

/** Stable key for de-duplication: same merchant, different store number or spacing → same key. */
export function descriptionKey(raw: string): string {
  const words = coreWords(flat(stripPrefix(raw)));
  return words.length ? words.join(" ") : flat(raw.toUpperCase());
}

/** Uppercase, '*' as a space, single spaces: the form rules are matched against. */
export const matchForm = (s: string) => flat(s.toUpperCase());
