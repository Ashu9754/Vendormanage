/**
 * Detect format → extract a table of rows from client report files.
 *
 *  csv / xls / xlsx  → exact cell values (shared spreadsheet parser)
 *  docx              → the largest table in the document (mammoth → HTML tables);
 *                      falls back to delimited text lines
 *  doc (legacy)      → body text (word-extractor) → delimited text lines
 *  pdf               → text items with page coordinates (pdf.js via unpdf), grouped into
 *                      lines by y and into columns by the header row's x positions
 *  gsheet            → the sheet's XLSX export, fetched from a docs.google.com share link
 *
 * PDF/DOC/DOCX extraction is best-effort: the result is always shown in a
 * preview for the admin to confirm before anything is imported, and every
 * heuristic decision (dropped lines, chosen table) is reported as a warning.
 */
import { BadRequest } from "../errors";
import { MAX_DATA_ROWS, MAX_FILE_BYTES, parseSpreadsheet } from "../imports/parse-file";
import { plural } from "../format";

export type SourceFormat = "csv" | "xls" | "xlsx" | "pdf" | "doc" | "docx" | "gsheet";

export interface ExtractedTable {
  format: SourceFormat;
  method: string;
  headers: string[];
  rows: { rowNumber: number; raw: Record<string, string> }[];
  warnings: string[];
}

export const MIME: Record<SourceFormat, string> = {
  csv: "text/csv",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  gsheet: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

/** Detects the real format from the file signature (and extension for container formats). */
export function detectReportFormat(fileName: string, buf: Buffer): Exclude<SourceFormat, "gsheet"> {
  if (buf.length === 0) throw BadRequest("The file is empty.");
  if (buf.length > MAX_FILE_BYTES) throw BadRequest(`The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  const ext = (fileName.toLowerCase().split(".").pop() ?? "").trim();
  const head = buf.subarray(0, 8);
  const isPdf = head.subarray(0, 5).toString("latin1") === "%PDF-";
  const isZip = head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
  const isOle = head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0;
  if (isPdf) return "pdf";
  if (isZip) {
    const listing = buf.subarray(0, Math.min(buf.length, 64 * 1024)).toString("latin1");
    if (listing.includes("word/")) return "docx";
    if (listing.includes("xl/")) return "xlsx";
    if (ext === "docx" || ext === "xlsx") return ext;
    throw BadRequest("This ZIP-based file is neither a Word (.docx) nor an Excel (.xlsx) document.");
  }
  if (isOle) {
    if (ext === "doc") return "doc";
    if (ext === "xls") return "xls";
    throw BadRequest("Legacy Office file: rename it to .doc or .xls to match its contents.");
  }
  if (ext === "csv" || ext === "txt") {
    if (buf.subarray(0, 4096).includes(0)) throw BadRequest("This .csv file contains binary data. Save it as CSV (UTF-8).");
    return "csv";
  }
  throw BadRequest("Unsupported file. Upload CSV, XLS, XLSX, PDF, DOC or DOCX (or use a Google Sheets link).");
}

// ─────────────── text → table helpers ───────────────

function finalise(format: SourceFormat, method: string, grid: string[][], warnings: string[], startRow = 1): ExtractedTable {
  const lines = grid.map((r) => r.map((c) => c.replace(/\s+/g, " ").trim()));
  const headerIdx = lines.findIndex((r) => r.filter(Boolean).length >= 2);
  if (headerIdx < 0) throw BadRequest("No table with a header row was found in this document.");
  if (headerIdx > 0) warnings.push(`Skipped ${plural(headerIdx, "line")} above the table header.`);
  const counts = new Map<string, number>();
  const headers = lines[headerIdx].map((h, i) => {
    let name = h || `Column ${i + 1}`;
    const n = (counts.get(name) ?? 0) + 1;
    counts.set(name, n);
    if (n > 1) name = `${name} (${n})`;
    return name;
  });
  const rows: ExtractedTable["rows"] = [];
  let dropped = 0;
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cells = lines[i];
    if (!cells.some(Boolean)) continue;
    if (cells.filter(Boolean).length < Math.min(2, headers.length)) {
      dropped++;
      continue;
    }
    // Repeated header rows (multi-page PDFs / Word tables split across pages)
    if (cells.every((c, j) => c === (lines[headerIdx][j] ?? ""))) continue;
    const raw: Record<string, string> = {};
    headers.forEach((h, j) => (raw[h] = cells[j] ?? ""));
    if (cells.length > headers.length && cells.slice(headers.length).some(Boolean)) {
      raw[headers[headers.length - 1]] = [raw[headers[headers.length - 1]], ...cells.slice(headers.length)].filter(Boolean).join(" ");
      warnings.push(`Line ${i + startRow}: more cells than headers; extra text merged into "${headers[headers.length - 1]}".`);
    }
    rows.push({ rowNumber: i + startRow, raw });
    if (rows.length > MAX_DATA_ROWS) throw BadRequest(`The document has more than ${MAX_DATA_ROWS.toLocaleString()} rows.`);
  }
  if (dropped) warnings.push(`Ignored ${plural(dropped, "line")} that did not look like table rows (titles, totals, notes).`);
  if (!rows.length) throw BadRequest("A header row was found but no data rows could be extracted.");
  return { format, method, headers, rows, warnings: warnings.slice(0, 50) };
}

/** Splits plain-text lines on tabs, pipes or runs of 2+ spaces. */
export function tableFromText(text: string): string[][] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/ /g, " "))
    .filter((l) => l.trim() && !/^[\s|+\-=_]+$/.test(l))
    .map((l) => (l.includes("\t") ? l.split("\t") : l.includes("|") ? l.replace(/^\s*\||\|\s*$/g, "").split("|") : l.trim().split(/\s{2,}/)));
}

const decodeEntities = (s: string) =>
  s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));

/** Parses <table> elements from mammoth's (simple, well-formed) HTML. */
export function tablesFromHtml(html: string): string[][][] {
  const tables: string[][][] = [];
  for (const t of html.match(/<table[\s\S]*?<\/table>/g) ?? []) {
    const rows: string[][] = [];
    for (const tr of t.match(/<tr[\s\S]*?<\/tr>/g) ?? []) {
      const cells = (tr.match(/<t[dh][\s\S]*?<\/t[dh]>/g) ?? []).map((c) => decodeEntities(c.replace(/<\/p>/g, " ").replace(/<[^>]+>/g, "")).trim());
      rows.push(cells);
    }
    if (rows.length) tables.push(rows);
  }
  return tables;
}

// ─────────────── format extractors ───────────────

async function extractDocx(buf: Buffer): Promise<ExtractedTable> {
  const mammoth = await import("mammoth");
  const { value: html } = await mammoth.convertToHtml({ buffer: buf });
  const tables = tablesFromHtml(html);
  const warnings: string[] = [];
  if (tables.length) {
    const best = tables.reduce((a, b) => (b.length > a.length ? b : a));
    if (tables.length > 1) warnings.push(`The document has ${tables.length} tables; the largest (${best.length} rows) was used.`);
    return finalise("docx", "docx-table", best, warnings);
  }
  const { value: text } = await mammoth.extractRawText({ buffer: buf });
  warnings.push("No Word table found; columns were split from text lines (tabs, | or 2+ spaces).");
  return finalise("docx", "docx-text", tableFromText(text), warnings);
}

async function extractDoc(buf: Buffer): Promise<ExtractedTable> {
  const { default: WordExtractor } = (await import("word-extractor")) as unknown as { default: new () => { extract(b: Buffer): Promise<{ getBody(): string }> } };
  const doc = await new WordExtractor().extract(buf);
  return finalise("doc", "doc-text", tableFromText(doc.getBody()), ["Legacy .doc: columns were split from text lines (tabs, | or 2+ spaces)."]);
}

interface PdfItem {
  str: string;
  x: number;
  y: number;
  w: number;
}

async function extractPdf(buf: Buffer): Promise<ExtractedTable> {
  const { getDocumentProxy } = await import("unpdf");
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    pdf = await getDocumentProxy(new Uint8Array(buf));
  } catch {
    throw BadRequest("The PDF could not be read (it may be encrypted or damaged).");
  }
  const lines: PdfItem[][] = [];
  let textItems = 0;
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const items: PdfItem[] = [];
    for (const it of content.items as { str?: string; transform?: number[]; width?: number }[]) {
      if (!it.str || !it.str.trim() || !it.transform) continue;
      items.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width ?? 0 });
    }
    textItems += items.length;
    // Group by baseline (top → bottom), tolerance 3pt.
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    let cur: PdfItem[] = [];
    let curY = Number.NaN;
    for (const it of items) {
      if (cur.length && Math.abs(it.y - curY) > 3) {
        lines.push(cur.sort((a, b) => a.x - b.x));
        cur = [];
      }
      if (!cur.length) curY = it.y;
      cur.push(it);
    }
    if (cur.length) lines.push(cur.sort((a, b) => a.x - b.x));
  }
  if (!textItems) throw BadRequest("This PDF has no extractable text (it is probably a scanned image). Ask the client for a CSV/Excel export.");

  // Merge items into cells: a gap wider than ~1.5 characters starts a new cell.
  const toCells = (line: PdfItem[]) => {
    const cells: { text: string; x: number }[] = [];
    let last: PdfItem | null = null;
    for (const it of line) {
      const gap = last ? it.x - (last.x + last.w) : Infinity;
      if (last && gap < 6) cells[cells.length - 1].text += (gap > 1 ? " " : "") + it.str;
      else cells.push({ text: it.str, x: it.x });
      last = it;
    }
    return cells.map((c) => ({ ...c, text: c.text.trim() })).filter((c) => c.text);
  };
  const cellLines = lines.map(toCells);
  const headerIdx = cellLines.findIndex((c) => c.length >= 2);
  if (headerIdx < 0) throw BadRequest("No table with a header row was found in this PDF.");
  const header = cellLines[headerIdx];
  // Assign each cell to the header column whose x range contains it (nearest start otherwise).
  const starts = header.map((h) => h.x);
  const colFor = (x: number) => {
    let best = 0;
    for (let i = 0; i < starts.length; i++) if (x >= starts[i] - 4) best = i;
    return best;
  };
  const grid: string[][] = cellLines.map((cells, li) => {
    if (li <= headerIdx) return cells.map((c) => c.text);
    const row = new Array(header.length).fill("");
    for (const c of cells) {
      const i = colFor(c.x);
      row[i] = row[i] ? `${row[i]} ${c.text}` : c.text;
    }
    return row;
  });
  return finalise("pdf", "pdf-text-positions", grid.slice(headerIdx), [], headerIdx + 1);
}

export async function extractReport(fileName: string, buf: Buffer, forced?: SourceFormat): Promise<ExtractedTable> {
  const format = forced ?? detectReportFormat(fileName, buf);
  switch (format) {
    case "csv":
    case "xls":
    case "xlsx":
    case "gsheet": {
      const sheet = parseSpreadsheet(buf, format === "gsheet" ? "xlsx" : format);
      const warnings = sheet.skippedAbove ? [`Skipped ${plural(sheet.skippedAbove, "line")} above the table header (e.g. a report title).`] : [];
      return { format, method: "spreadsheet", headers: sheet.headers, rows: sheet.rows, warnings };
    }
    case "docx":
      return extractDocx(buf);
    case "doc":
      return extractDoc(buf);
    case "pdf":
      return extractPdf(buf);
  }
}

// ─────────────── Google Sheets (share link → XLSX export) ───────────────

const ALLOWED_HOSTS = [/^docs\.google\.com$/, /^[a-z0-9-]+\.googleusercontent\.com$/];

/**
 * Downloads a Google Sheet shared as "Anyone with the link can view" by
 * requesting its XLSX export. Only Google hosts are contacted (no SSRF), and
 * redirects are followed manually so every hop is host-checked.
 * Private sheets need a connected Google account (not configured) — export the file instead.
 */
export async function fetchGoogleSheet(url: string): Promise<{ buffer: Buffer; fileName: string; exportUrl: string }> {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    throw BadRequest("Enter a valid Google Sheets link.");
  }
  const m = u.pathname.match(/^\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/);
  if (u.protocol !== "https:" || u.hostname !== "docs.google.com" || !m) throw BadRequest("Only https://docs.google.com/spreadsheets/d/… links are supported.");
  const gid = u.searchParams.get("gid") ?? u.hash.match(/gid=(\d+)/)?.[1];
  const exportUrl = `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=xlsx${gid ? `&gid=${gid}` : ""}`;
  let next = exportUrl;
  for (let hop = 0; hop < 5; hop++) {
    const res = await fetch(next, { redirect: "manual", signal: AbortSignal.timeout(20_000) });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) break;
      const nu = new URL(loc, next);
      if (nu.protocol !== "https:" || !ALLOWED_HOSTS.some((h) => h.test(nu.hostname))) throw BadRequest("The Google Sheets link redirected to an unexpected host.");
      if (nu.hostname === "accounts.google.com" || /ServiceLogin/.test(nu.pathname)) break;
      next = nu.toString();
      continue;
    }
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || type.includes("text/html")) break;
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > MAX_FILE_BYTES) throw BadRequest("The sheet export is larger than 10 MB.");
    const ab = await res.arrayBuffer();
    if (ab.byteLength > MAX_FILE_BYTES) throw BadRequest("The sheet export is larger than 10 MB.");
    return { buffer: Buffer.from(ab), fileName: `google-sheet-${m[1].slice(0, 10)}.xlsx`, exportUrl };
  }
  throw BadRequest("The sheet could not be downloaded. Share it as 'Anyone with the link can view', or download it as .xlsx/.csv and upload the file.");
}
