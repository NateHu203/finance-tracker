import type { PdfLine } from "./pdf";

/** The last 4 digits of the first "Account # 0000 1111 2222[ 3333]" a statement prints, or null. */
export function lastFour(lines: PdfLine[]): string | null {
  for (const l of lines) {
    const m = l.text.match(/Account\s*#\s*((?:\d{4}\s*){3,4})/);
    if (m) return m[1].trim().split(/\s+/).pop()!;
  }
  return null;
}
