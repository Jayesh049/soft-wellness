// SheetJS 0.20.3 from cdn.sheetjs.com (the npm registry copy stops at 0.18.5,
// which has a prototype-pollution and a ReDoS advisory reachable from uploads).
import * as xlsx from "xlsx";
import { UnprocessableInputError, UnsupportedMediaTypeError } from "../diseases/errors.js";

/** A lab report sheet has tens of rows; these bounds only stop pathological files. */
const MAX_ROWS_PER_SHEET = 5000;
const MAX_COLS_PER_SHEET = 200;
const MAX_CELLS_PER_SHEET = 200_000;

export type TabularExtractResult = {
  text: string;
};

function clip(text: string, maxChars: number): string {
  const t = text.trim();
  return t.length > maxChars ? t.slice(0, maxChars) : t;
}

export function extractTextFromXlsxBase64(
  xlsxBase64: string,
  opts?: { maxBytes?: number; maxChars?: number; maxSheets?: number }
): TabularExtractResult {
  const maxBytes = opts?.maxBytes ?? 6 * 1024 * 1024; // 6 MB
  const maxChars = opts?.maxChars ?? 60_000;
  const maxSheets = opts?.maxSheets ?? 10;

  if (xlsxBase64.length > Math.ceil((maxBytes * 4) / 3) + 4) {
    throw new Error(`XLSX too large. Limit is ${maxBytes} bytes.`);
  }
  const buf = Buffer.from(xlsxBase64, "base64");
  if (buf.byteLength === 0) throw new Error("Empty XLSX payload.");
  if (buf.byteLength > maxBytes) {
    throw new Error(`XLSX too large (${buf.byteLength} bytes). Limit is ${maxBytes} bytes.`);
  }
  // .xlsx is a zip ("PK"); legacy .xls is an OLE2 compound file.
  const isZip = buf[0] === 0x50 && buf[1] === 0x4b;
  const isOle = buf.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]));
  if (!isZip && !isOle) throw new UnsupportedMediaTypeError("The upload is not an Excel workbook.");

  // First a one-row pass: cheap, and it exposes each sheet's declared size
  // (!fullref) so a wide sheet is refused before every column is materialised.
  const probe = xlsx.read(buf, { type: "buffer", sheetRows: 1, cellFormula: false, cellHTML: false });
  let maxCols = 1;
  for (const name of (probe.SheetNames ?? []).slice(0, maxSheets)) {
    const full = probe.Sheets?.[name]?.["!fullref"] ?? probe.Sheets?.[name]?.["!ref"];
    if (!full) continue;
    const r = xlsx.utils.decode_range(full);
    const cols = r.e.c - r.s.c + 1;
    if (cols > MAX_COLS_PER_SHEET) throw new UnprocessableInputError(`Sheet "${name}" has ${cols} columns; a lab report has far fewer.`);
    maxCols = Math.max(maxCols, cols);
  }

  // Then the real pass, with rows capped so rows x columns stays bounded.
  // Longer sheets are read from the top, which is where report tables live.
  const sheetRows = Math.max(1, Math.min(MAX_ROWS_PER_SHEET, Math.floor(MAX_CELLS_PER_SHEET / maxCols)));
  const wb = xlsx.read(buf, { type: "buffer", sheetRows, cellFormula: false, cellHTML: false });
  const names = (wb.SheetNames ?? []).slice(0, maxSheets);
  const parts: string[] = [];
  let total = 0;

  for (const name of names) {
    const sheet = wb.Sheets?.[name];
    if (!sheet) continue;
    const csv = xlsx.utils.sheet_to_csv(sheet, { blankrows: false });
    const trimmed = csv.trim();
    if (trimmed.length === 0) continue;
    parts.push(`--- Sheet: ${name} ---\n${trimmed}`);
    total += trimmed.length;
    if (total > maxChars) break;
  }

  const joined = parts.join("\n\n");
  if (!joined) throw new Error("No readable cells found in XLSX.");
  return { text: clip(joined, maxChars) };
}

export function extractTextFromCsvText(
  csvText: string,
  opts?: { maxChars?: number }
): TabularExtractResult {
  const maxChars = opts?.maxChars ?? 60_000;
  if (!csvText || csvText.trim().length === 0) throw new Error("Empty CSV text.");
  return { text: clip(csvText, maxChars) };
}

