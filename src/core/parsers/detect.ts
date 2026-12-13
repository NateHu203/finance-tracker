import type { ParsedStatement } from "../types";
import { looksLikeBoaCsv, parseBoaCsv } from "./boaCsv";
import { NOT_A_STATEMENT, UnsupportedFileError } from "./errors";

export { UnsupportedFileError } from "./errors";

const isPdf = (b: Uint8Array) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46; // %PDF

/** Work out which account a file belongs to and parse it. Throws UnsupportedFileError with a user-facing message. */
export async function detectAndParse(fileName: string, bytes: Uint8Array): Promise<ParsedStatement> {
  if (isPdf(bytes)) {
    const [{ pdfLines }, { looksLikeBoaPdf, parseBoaPdf }, { looksLikeBoaCardPdf, parseBoaCardPdf }, { parseRobinhoodPdf }] = await Promise.all([
      import("./pdf"),
      import("./boaPdf"),
      import("./boaCardPdf"),
      import("./robinhood"),
    ]);
    const lines = await pdfLines(bytes);
    if (looksLikeBoaCardPdf(lines)) return parseBoaCardPdf(lines);
    // BoA first: a BoA statement mentions Robinhood when it pays the card.
    return looksLikeBoaPdf(lines) ? parseBoaPdf(lines) : parseRobinhoodPdf(lines);
  }
  if (/\.csv$/i.test(fileName) || !bytes.some((b) => b === 0)) {
    const text = new TextDecoder().decode(bytes).replace(/^﻿/, "");
    if (looksLikeBoaCsv(text)) return parseBoaCsv(text);
    const { looksLikeRobinhoodCsv, parseRobinhoodCsv } = await import("./robinhood");
    if (looksLikeRobinhoodCsv(text)) return parseRobinhoodCsv(text);
  }
  throw new UnsupportedFileError(NOT_A_STATEMENT);
}
