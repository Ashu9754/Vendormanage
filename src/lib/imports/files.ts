import * as XLSX from "xlsx";
import { IMPORT_FIELDS } from "./columns";

/** Neutralise spreadsheet formula injection in exported cells. */
export const safeCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
};

export function toCsv(rows: unknown[][]): Buffer {
  const esc = (v: unknown) => {
    const s = safeCell(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return Buffer.from("﻿" + rows.map((r) => r.map(esc).join(",")).join("\r\n") + "\r\n", "utf8");
}

export function toXlsx(sheets: { name: string; rows: unknown[][] }[]): Buffer {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s.rows.map((r) => r.map(safeCell))), s.name);
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

export function templateFile(format: "csv" | "xlsx", lists: { languages: string[]; workTypes: string[]; platforms: string[] }) {
  const header = IMPORT_FIELDS.map((f) => f.label);
  if (format === "csv") return toCsv([header]);
  const instructions: unknown[][] = [
    ["Column", "Required", "Notes"],
    ...IMPORT_FIELDS.map((f) => [f.label, f.required === true ? "Yes" : f.required ? "Yes, unless a default project is selected" : "No", f.hint]),
    [],
    ["One row = one assignment. A candidate can have several rows on the same project (one per language × work type), each with its own External Candidate ID."],
    ["Re-uploading the same file is safe: rows that already exist are reported as duplicates and are not created again."],
    [],
    ["Valid languages", lists.languages.join(", ")],
    ["Valid work types", lists.workTypes.join(", ")],
    ["Valid platforms", lists.platforms.join(", ")],
  ];
  return toXlsx([
    { name: "Assignments", rows: [header] },
    { name: "Instructions", rows: instructions },
  ]);
}
