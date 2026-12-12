import path from "node:path";
import { GlobalWorkerOptions } from "pdfjs-dist/legacy/build/pdf.mjs";
import { makePdf } from "@/test/makePdf";
import { pdfLines } from "./pdf";

GlobalWorkerOptions.workerSrc = path.join(__dirname, "../../../node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs");

describe("pdfLines", () => {
  it("gives each line its height on the page, top to bottom", async () => {
    const lines = await pdfLines(makePdf([[[72, 700, "First"], [300, 701, "row"], [72, 680, "Second"]]]));
    expect(lines.map((l) => [l.line, l.text, l.y])).toEqual([
      [1, "First row", 700],
      [2, "Second", 680],
    ]);
  });
});
