import { useEffect, useRef, useState } from "react";
import { FileText, Minus, Plus, X } from "lucide-react";
import Papa from "papaparse";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { pdfLines } from "@/core/parsers/pdf";
import { Modal, quietButton } from "./kit";
import { openStatementFile, readStatementFile } from "./platform";

/** The statement to show, and optionally the spot a transaction came from. */
export interface PreviewTarget {
  fileName: string;
  storedPath: string;
  subtitle?: string;
  page?: number | null;
  line?: number | null;
}

type Loaded = { kind: "pdf"; bytes: Uint8Array } | { kind: "csv"; rows: string[][] } | { kind: "missing" };

const ZOOMS = [0.75, 1, 1.25, 1.5, 2];
const isCsv = (t: PreviewTarget) => /\.csv$/i.test(t.fileName) || /\.csv$/i.test(t.storedPath);

/** The original statement in a large dialog: PDF pages drawn by pdf.js, or a CSV as a table. */
export function StatementPreview({ target, onClose }: { target: PreviewTarget; onClose: () => void }) {
  const [file, setFile] = useState<Loaded | null>(null);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    let live = true;
    readStatementFile(target.storedPath)
      .then((bytes) => {
        if (!live) return;
        if (!isCsv(target)) return setFile({ kind: "pdf", bytes });
        const rows = Papa.parse<string[]>(new TextDecoder().decode(bytes)).data;
        while (rows.length && rows[rows.length - 1].every((c) => !c.trim())) rows.pop();
        setFile({ kind: "csv", rows });
      })
      .catch(() => live && setFile({ kind: "missing" }));
    return () => {
      live = false;
    };
  }, [target]);

  const where = target.page ? `Page ${target.page}${target.line ? `, line ${target.line}` : ""}` : target.line ? `Line ${target.line}` : "";
  const z = ZOOMS.indexOf(zoom);

  return (
    <Modal label={target.fileName} wide onClose={onClose}>
      <div className="flex shrink-0 items-center gap-3 border-b border-line px-5 py-3.5">
        <FileText size={18} strokeWidth={1.75} aria-hidden className="text-sheet-muted" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-bold text-sheet-hi">{target.fileName}</h2>
          {(target.subtitle || where) && <p className="truncate text-xs text-sheet-muted">{[target.subtitle, where].filter(Boolean).join(" · ")}</p>}
        </div>
        {file?.kind === "pdf" && (
          <div className="flex items-center rounded-md shadow-[inset_0_0_0_1px_#D9D8D4]">
            <button aria-label="Zoom out" disabled={z === 0} onClick={() => setZoom(ZOOMS[z - 1])} className="p-1.5 text-sheet-muted hover:text-sheet-ink disabled:opacity-40">
              <Minus size={14} aria-hidden />
            </button>
            <span className="num w-11 text-center text-xs text-sheet-ink">{Math.round(zoom * 100)}%</span>
            <button aria-label="Zoom in" disabled={z === ZOOMS.length - 1} onClick={() => setZoom(ZOOMS[z + 1])} className="p-1.5 text-sheet-muted hover:text-sheet-ink disabled:opacity-40">
              <Plus size={14} aria-hidden />
            </button>
          </div>
        )}
        {file?.kind !== "missing" && (
          <button onClick={() => openStatementFile(target.storedPath)} className={quietButton}>
            Open in Preview
          </button>
        )}
        <button aria-label="Close" onClick={onClose} className="rounded-md p-1.5 text-sheet-muted hover:bg-black/[.05] hover:text-sheet-ink">
          <X size={16} aria-hidden />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto bg-[#F1F1EF]">
        {!file && <p className="p-8 text-sheet-muted">Opening {target.fileName}…</p>}
        {file?.kind === "missing" && (
          <p className="p-8 text-sheet-muted">This file isn't in the app's data folder anymore. Import the statement again to see it here.</p>
        )}
        {file?.kind === "pdf" && <PdfPages bytes={file.bytes} zoom={zoom} page={target.page ?? null} line={target.line ?? null} />}
        {file?.kind === "csv" && <CsvTable rows={file.rows} line={target.line ?? null} />}
      </div>
    </Modal>
  );
}

const MARK = "rgb(255 212 59 / .38)";

function CsvTable({ rows, line }: { rows: string[][]; line: number | null }) {
  const mark = useRef<HTMLTableRowElement>(null);
  useEffect(() => mark.current?.scrollIntoView?.({ block: "center" }), []);
  const cols = Math.max(...rows.map((r) => r.length));
  return (
    <table className="m-5 w-[calc(100%-40px)] border-collapse bg-white text-[12.5px] shadow-[0_0_0_1px_#E3E2DF]">
      <tbody>
        {rows.map((r, i) => {
          const n = i + 1;
          return (
            <tr key={n} ref={n === line ? mark : undefined} aria-current={n === line ? "true" : undefined} style={n === line ? { background: MARK } : undefined} className="border-t border-line first:border-t-0">
              <th scope="row" className="num w-10 bg-[#FAFAF9] px-2 py-1.5 text-right font-normal text-sheet-faint">{n}</th>
              {Array.from({ length: cols }, (_, c) => (
                <td key={c} className="px-2.5 py-1.5 whitespace-nowrap text-sheet-ink">{r[c] ?? ""}</td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Draws every page with pdf.js, fit to the dialog's width times `zoom`, and marks the transaction's line. */
function PdfPages({ bytes, zoom, page, line }: { bytes: Uint8Array; zoom: number; page: number | null; line: number | null }) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = host.current!;
    let live = true;
    let destroy = () => {};
    (async () => {
      // Same legacy build the importer uses: it carries polyfills WKWebView lacks.
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      if (!pdfjs.GlobalWorkerOptions.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
      const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 });
      destroy = () => void task.destroy();
      const doc = await task.promise;
      const mark = page && line ? (await pdfLines(bytes)).find((l) => l.page === page && l.line === line) : undefined;
      if (!live) return;
      el.replaceChildren();
      const width = el.clientWidth - 40;
      const dpr = window.devicePixelRatio || 1;
      for (let p = 1; p <= doc.numPages && live; p++) {
        const pg = await doc.getPage(p);
        const scale = (width / pg.getViewport({ scale: 1 }).width) * zoom;
        const vp = pg.getViewport({ scale });
        const wrap = document.createElement("div");
        wrap.className = "pdf-page relative mx-auto mb-4 bg-white shadow-[0_0_0_.5px_rgba(0,0,0,.1),0_6px_18px_-8px_rgba(0,0,0,.18)]";
        wrap.setAttribute("role", "img");
        wrap.setAttribute("aria-label", `Page ${p} of ${doc.numPages}`);
        Object.assign(wrap.style, { width: `${vp.width}px`, height: `${vp.height}px` });
        wrap.style.setProperty("--scale-factor", String(scale));
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(vp.width * dpr);
        canvas.height = Math.floor(vp.height * dpr);
        Object.assign(canvas.style, { width: "100%", height: "100%", display: "block" });
        wrap.append(canvas);
        if (mark && p === page) {
          const [, y] = vp.convertToViewportPoint(0, mark.y);
          const band = document.createElement("div");
          band.className = "pointer-events-none absolute inset-x-0 z-[1] mix-blend-multiply";
          Object.assign(band.style, { top: `${y - 10 * scale}px`, height: `${14 * scale}px`, background: MARK });
          wrap.append(band);
        }
        const text = document.createElement("div");
        text.className = "textLayer";
        wrap.append(text);
        el.append(wrap);
        await pg.render({ canvas, viewport: pg.getViewport({ scale: scale * dpr }) }).promise;
        await new pdfjs.TextLayer({ textContentSource: await pg.getTextContent(), container: text, viewport: vp }).render();
        if (mark && p === page) wrap.querySelector<HTMLElement>(".mix-blend-multiply")?.scrollIntoView?.({ block: "center" });
      }
    })().catch(() => live && setFailed(true));
    return () => {
      live = false;
      destroy();
    };
  }, [bytes, zoom, page, line]);

  if (failed) return <p className="p-8 text-sheet-muted">This PDF couldn't be drawn here. Use Open in Preview to see it.</p>;
  return <div ref={host} className="px-5 pt-5 pb-1" />;
}
