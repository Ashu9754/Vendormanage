import * as XLSX from "xlsx";
import { BadRequest } from "../errors";

export const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_DATA_ROWS = 10_000;

export type SheetType = "csv" | "xls" | "xlsx";

/** Validates extension AND file signature, so a renamed file can't slip through. */
export function detectFileType(fileName: string, buf: Buffer): SheetType {
  if (buf.length === 0) throw BadRequest("The file is empty.");
  if (buf.length > MAX_FILE_BYTES) throw BadRequest(`The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  const ext = fileName.toLowerCase().split(".").pop();
  const isZip = buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
  const isOle = buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0;
  if (ext === "xlsx") {
    if (!isZip) throw BadRequest("This .xlsx file is not a valid Excel workbook.");
    return "xlsx";
  }
  if (ext === "xls") {
    if (!isOle) throw BadRequest("This .xls file is not a valid legacy Excel workbook.");
    return "xls";
  }
  if (ext === "csv") {
    if (isZip || isOle || buf.subarray(0, 4096).includes(0)) throw BadRequest("This .csv file contains binary data. Save it as CSV (UTF-8).");
    return "csv";
  }
  throw BadRequest("Unsupported file type. Upload a .csv, .xls or .xlsx file.");
}

export interface ParsedSheet {
  /** Non-table lines above the header (e.g. a report title) that were skipped. */
  skippedAbove?: number;
  headers: string[];
  rows: { rowNumber: number; raw: Record<string, string> }[];
}

function cellText(cell: XLSX.CellObject | undefined): string {
  if (!cell || cell.v === undefined || cell.v === null) return "";
  if (cell.t === "n" && cell.z && XLSX.SSF.is_date(cell.z as string)) {
    const d = XLSX.SSF.parse_date_code(cell.v as number);
    return `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`;
  }
  if (cell.t === "d" && cell.v instanceof Date) return cell.v.toISOString().slice(0, 10);
  if (cell.t === "n") {
    const n = cell.v as number;
    return Number.isInteger(n) ? BigInt(Math.trunc(n)).toString() : String(n);
  }
  if (cell.t === "b") return cell.v ? "TRUE" : "FALSE";
  if (cell.t === "e") return "";
  return String(cell.v).trim();
}

/** Parses the first worksheet. Header = first non-empty row. Fully blank rows are skipped but keep their spreadsheet row numbers. */
export function parseSpreadsheet(buf: Buffer, type: SheetType): ParsedSheet {
  let wb: XLSX.WorkBook;
  try {
    if (type === "csv") {
      const text = new TextDecoder("utf-8").decode(buf).replace(/^﻿/, "");
      wb = XLSX.read(text, { type: "string", raw: true, sheetRows: MAX_DATA_ROWS + 50 });
    } else {
      wb = XLSX.read(buf, { type: "buffer", sheetRows: MAX_DATA_ROWS + 50, cellFormula: false, cellHTML: false, cellNF: true }); // cellNF: keep number formats so date cells are recognised
    }
  } catch {
    throw BadRequest("The file could not be read. Check that it is a valid CSV or Excel file.");
  }
  const ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws || !ws["!ref"]) throw BadRequest("The first worksheet is empty.");
  const range = XLSX.utils.decode_range(ws["!ref"]);
  const at = (r: number, c: number) => cellText(ws[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined);

  // Header = first row with at least two filled cells (skips report titles above the table);
  // a single-column sheet falls back to its first non-empty row.
  let headerRow = -1;
  let firstNonEmpty = -1;
  for (let r = range.s.r; r <= range.e.r && headerRow < 0; r++) {
    let filled = 0;
    for (let c = range.s.c; c <= range.e.c; c++) if (at(r, c)) filled++;
    if (filled && firstNonEmpty < 0) firstNonEmpty = r;
    if (filled >= 2) headerRow = r;
  }
  if (headerRow < 0) headerRow = firstNonEmpty;
  if (headerRow < 0) throw BadRequest("The file has no header row.");
  const skippedAbove = headerRow - range.s.r;

  const headers: string[] = [];
  const counts = new Map<string, number>();
  const cols: number[] = [];
  for (let c = range.s.c; c <= range.e.c; c++) {
    let h = at(headerRow, c) || `Column ${c + 1}`;
    const n = (counts.get(h) ?? 0) + 1;
    counts.set(h, n);
    if (n > 1) h = `${h} (${n})`;
    headers.push(h);
    cols.push(c);
  }
  // Drop trailing auto-named empty columns.
  while (headers.length && /^Column \d+$/.test(headers[headers.length - 1])) {
    const c = cols[cols.length - 1];
    let any = false;
    for (let r = headerRow + 1; r <= range.e.r && !any; r++) any = !!at(r, c);
    if (any) break;
    headers.pop();
    cols.pop();
  }

  const rows: ParsedSheet["rows"] = [];
  for (let r = headerRow + 1; r <= range.e.r; r++) {
    const raw: Record<string, string> = {};
    let any = false;
    cols.forEach((c, i) => {
      const v = at(r, c);
      raw[headers[i]] = v;
      if (v) any = true;
    });
    if (!any) continue;
    rows.push({ rowNumber: r + 1, raw });
    if (rows.length > MAX_DATA_ROWS) throw BadRequest(`The file has more than ${MAX_DATA_ROWS.toLocaleString()} data rows. Split it into smaller files.`);
  }
  if (rows.length === 0) throw BadRequest("The file has a header row but no data rows.");
  return { headers, rows, skippedAbove };
}
