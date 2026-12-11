import type { ParsedStatement } from "../types";
import { NOT_A_STATEMENT, UnsupportedFileError } from "./errors";

/*
 * BLOCKED on a real (redacted) Robinhood Gold Card statement — see plan Task 5 step 5.
 * Until then a Robinhood file is recognised but not read, so nothing is imported
 * half-way and the user gets a clear message.
 */

const ROBINHOOD_NOT_YET = "Robinhood statements can't be read yet. Add a sample statement so the reader can be built.";

export async function parseRobinhoodPdf(bytes: Uint8Array): Promise<ParsedStatement> {
  const text = await pdfText(bytes);
  if (/robinhood/i.test(text)) throw new UnsupportedFileError(ROBINHOOD_NOT_YET);
  throw new UnsupportedFileError(NOT_A_STATEMENT);
}

export const looksLikeRobinhoodCsv = (text: string) => /robinhood/i.test(text.slice(0, 2000));

export function parseRobinhoodCsv(_text: string): ParsedStatement {
  throw new UnsupportedFileError(ROBINHOOD_NOT_YET);
}

/** Text items with page and y position, grouped into lines per page. */
export async function pdfLines(bytes: Uint8Array): Promise<Array<{ page: number; line: number; text: string }>> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const out: Array<{ page: number; line: number; text: string }> = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const content = await (await doc.getPage(p)).getTextContent();
    const rows = new Map<number, Array<{ x: number; s: string }>>();
    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const y = Math.round(item.transform[5]);
      const key = [...rows.keys()].find((k) => Math.abs(k - y) <= 2) ?? y;
      rows.set(key, [...(rows.get(key) ?? []), { x: item.transform[4], s: item.str }]);
    }
    [...rows.entries()]
      .sort((a, b) => b[0] - a[0])
      .forEach(([, parts], i) => {
        out.push({ page: p, line: i + 1, text: parts.sort((a, b) => a.x - b.x).map((q) => q.s).join(" ") });
      });
  }
  return out;
}

const pdfText = async (bytes: Uint8Array) => (await pdfLines(bytes)).map((l) => l.text).join("\n");
