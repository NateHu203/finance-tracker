import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { NOT_A_STATEMENT, UnsupportedFileError } from "./errors";

export interface PdfLine {
  page: number;
  /** 1-based line on its page, top to bottom. */
  line: number;
  text: string;
  /** Height of the line's baseline on its page, in points from the bottom. */
  y: number;
  /** The text pieces on this line, left to right, with their x position in points. */
  parts: Array<{ x: number; s: string }>;
}

/** Text pieces grouped into lines per page (pieces within 2pt of each other vertically share a line). */
export async function pdfLines(bytes: Uint8Array): Promise<PdfLine[]> {
  // The legacy build carries polyfills (e.g. Math.sumPrecise) that WKWebView and Node lack.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // Vite serves the worker as an asset; tests point this at the file on disk first.
  if (!pdfjs.GlobalWorkerOptions.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 });
  let doc;
  try {
    doc = await task.promise;
  } catch {
    throw new UnsupportedFileError(NOT_A_STATEMENT);
  }
  const out: PdfLine[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const content = await (await doc.getPage(p)).getTextContent();
    const rows = new Map<number, Array<{ x: number; s: string }>>();
    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const y = Math.round(item.transform[5]);
      const key = [...rows.keys()].find((k) => Math.abs(k - y) <= 2) ?? y;
      rows.set(key, [...(rows.get(key) ?? []), { x: item.transform[4], s: item.str.trim() }]);
    }
    [...rows.entries()]
      .sort((a, b) => b[0] - a[0])
      .forEach(([y, parts], i) => {
        const sorted = parts.sort((a, b) => a.x - b.x);
        out.push({ page: p, line: i + 1, text: sorted.map((q) => q.s).join(" "), y, parts: sorted });
      });
  }
  await task.destroy();
  return out;
}
