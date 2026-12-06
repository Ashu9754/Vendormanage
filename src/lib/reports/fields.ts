import type { ReportType, WorkUnit } from "@prisma/client";
import { normaliseHeader } from "../imports/columns";
import { parseDate } from "../services/assignment-core";
import type { WorkValues } from "../work/core";
import { normaliseWorkStatus } from "../work/statuses";

export const REPORT_FIELD_KEYS = [
  "externalCandidateId", "projectCode", "platform", "language", "workDate", "taskRef", "unit",
  "submittedQty", "approvedQty", "rejectedQty", "reworkQty", "finalApprovedQty", "clientAmount", "status", "qcRemarks", "approvalDate",
] as const;
export type ReportField = (typeof REPORT_FIELD_KEYS)[number];

export interface ReportFieldDef {
  field: ReportField;
  label: string;
  required: boolean | "unlessDefault";
  hint: string;
  synonyms: string[];
}

export const REPORT_FIELDS: ReportFieldDef[] = [
  { field: "externalCandidateId", label: "External Candidate ID", required: true, hint: "The worker's ID on the client platform (mapped to a TSB assignment)", synonyms: ["externalcandidateid", "workerid", "externalid", "extid", "annotatorid", "contributorid", "raterid", "userid", "platformid", "candidateexternalid", "worker"] },
  { field: "projectCode", label: "Project ID", required: "unlessDefault", hint: "TSB project code; optional if the report has a project", synonyms: ["projectid", "projectcode", "project", "tsbproject", "tsbprojectid"] },
  { field: "platform", label: "External Platform", required: false, hint: "Optional; checked against the mapping's platform", synonyms: ["platform", "externalplatform", "source"] },
  { field: "language", label: "Language", required: false, hint: "Optional; must match the mapped assignment's language", synonyms: ["language", "lang", "locale", "languagecode"] },
  { field: "workDate", label: "Work Date", required: "unlessDefault", hint: "Date of the work; defaults to the report period end", synonyms: ["workdate", "date", "taskdate", "reportdate", "day", "weekending", "periodend", "workday"] },
  { field: "taskRef", label: "Task / Batch Ref", required: false, hint: "Optional task, batch or job reference (distinguishes several records on one day)", synonyms: ["taskref", "taskid", "task", "batch", "batchid", "jobid", "reference", "ref", "workid"] },
  { field: "unit", label: "Unit", required: false, hint: "Hours or Units; defaults to the report's unit", synonyms: ["unit", "uom", "units"] },
  { field: "submittedQty", label: "Submitted Qty/Hours", required: false, hint: "Required in initial work reports", synonyms: ["submittedqty", "submittedhrs", "submittedhours", "submitted", "hours", "totalhours", "hoursworked", "workedhrs", "workedhours", "quantity", "qty", "tasks"] },
  { field: "approvedQty", label: "Approved Qty/Hours", required: false, hint: "", synonyms: ["approvedqty", "approvedhrs", "approvedhours", "acceptedhrs", "acceptedhours", "accepted", "approved", "acceptedqty"] },
  { field: "rejectedQty", label: "Rejected Qty/Hours", required: false, hint: "", synonyms: ["rejectedqty", "rejectedhrs", "rejectedhours", "rejected"] },
  { field: "reworkQty", label: "Rework Qty/Hours", required: false, hint: "", synonyms: ["reworkqty", "reworkhrs", "reworkhours", "rework"] },
  { field: "finalApprovedQty", label: "Final Approved Qty/Hours", required: false, hint: "Required in final approval reports", synonyms: ["finalapprovedqty", "finalapproved", "finalapprovedhrs", "finalapprovedhours", "finalhours", "finalqty", "billablehrs", "billablehours"] },
  { field: "clientAmount", label: "Client Amount", required: false, hint: "Amount the client reports as payable", synonyms: ["clientamount", "payable", "payableamount", "amount", "earnings", "totalamount", "total"] },
  { field: "status", label: "Work Status", required: false, hint: "Client QC status (Approved, Accepted, Rework, Rejected, Paid …)", synonyms: ["status", "qcstatus", "workstatus", "result", "qcresult", "reviewstatus"] },
  { field: "qcRemarks", label: "QC Remarks", required: false, hint: "", synonyms: ["qcremarks", "remarks", "comments", "comment", "feedback", "notes", "qccomments"] },
  { field: "approvalDate", label: "Approval Date", required: false, hint: "", synonyms: ["approvaldate", "approvedon", "approveddate", "dateapproved"] },
];

export type ReportMapping = Partial<Record<ReportField, string | null>>;

export function detectReportMapping(headers: string[], seed?: ReportMapping): ReportMapping {
  const used = new Set<string>();
  const m: ReportMapping = {};
  // Template mapping first (only for headers present in this file), then synonyms.
  for (const def of REPORT_FIELDS) {
    const h = seed?.[def.field];
    if (h && headers.includes(h) && !used.has(h)) {
      m[def.field] = h;
      used.add(h);
    }
  }
  for (const def of REPORT_FIELDS) {
    if (m[def.field]) continue;
    const hit = headers.find((h) => !used.has(h) && def.synonyms.includes(normaliseHeader(h)));
    m[def.field] = hit ?? null;
    if (hit) used.add(hit);
  }
  return m;
}

export function reportMappingProblems(m: ReportMapping, headers: string[], has: { project: boolean; periodEnd: boolean }): string[] {
  const out: string[] = [];
  const seen = new Map<string, string>();
  for (const def of REPORT_FIELDS) {
    const h = m[def.field];
    if (h && !headers.includes(h)) out.push(`Column "${h}" for ${def.label} is not in the file`);
    if (h) {
      if (seen.has(h)) out.push(`Column "${h}" is mapped to both ${seen.get(h)} and ${def.label}`);
      seen.set(h, def.label);
    }
  }
  if (!m.externalCandidateId) out.push("External Candidate ID must be mapped to a column");
  if (!m.projectCode && !has.project) out.push("Map a Project ID column or choose a project for this report");
  if (!m.workDate && !has.periodEnd) out.push("Map a Work Date column or set the report period end date");
  const valueCols: ReportField[] = ["submittedQty", "approvedQty", "rejectedQty", "reworkQty", "finalApprovedQty", "clientAmount", "status"];
  if (!valueCols.some((f) => m[f])) out.push("Map at least one quantity, amount or status column");
  return out;
}

// ─────────────── value parsing ───────────────

/** Quantities: "7.5", "7,5" (decimal comma), "1,234.5", "7:30" (h:mm), "7.5 hrs". */
export function parseQuantity(v: string): number | null | "invalid" {
  let s = v.trim().toLowerCase().replace(/\s*(hrs?|hours?|h|units?|tasks?|items?)\.?$/, "").trim();
  if (!s || s === "-" || s === "—") return null;
  const hm = s.match(/^(\d{1,4}):([0-5]\d)$/);
  if (hm) return Math.round((Number(hm[1]) + Number(hm[2]) / 60) * 100) / 100;
  if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(",", ".");
  s = s.replace(/,/g, "");
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) return "invalid";
  return Math.round(n * 100) / 100;
}

export function parseAmount(v: string): number | null | "invalid" {
  const s = v.trim().replace(/^(inr|usd|eur|gbp|rs\.?)\s*/i, "").replace(/[₹$€£\s]/g, "");
  if (!s || s === "-") return null;
  const n = Number(s.replace(/,/g, ""));
  if (!Number.isFinite(n) || n < 0 || n > 1e12) return "invalid";
  return Math.round(n * 100) / 100;
}

export function parseUnit(v: string): WorkUnit | null | "invalid" {
  const k = v.trim().toLowerCase();
  if (!k) return null;
  if (["h", "hr", "hrs", "hour", "hours"].includes(k)) return "HOURS";
  if (["unit", "units", "task", "tasks", "item", "items", "count", "qty"].includes(k)) return "UNITS";
  return "invalid";
}

export interface ParsedReportRow {
  projectCode: string;
  platform: string;
  language: string;
  externalId: string;
  workDate: Date | null;
  taskRef: string;
  values: WorkValues;
}

export interface FieldError {
  field: ReportField | "row";
  message: string;
}

const REQUIRED_BY_TYPE: Partial<Record<ReportType, ReportField>> = { INITIAL_WORK: "submittedQty", FINAL_APPROVAL: "finalApprovedQty" };

/** Converts one mapped row to typed values. Pure; collects every error. */
export function parseReportRow(data: Record<string, string>, ctx: { reportType: ReportType; defaultProjectCode?: string | null; periodEnd?: Date | null }) {
  const errors: FieldError[] = [];
  const s = (k: ReportField) => (data[k] ?? "").toString().trim();
  const externalId = s("externalCandidateId");
  if (!externalId) errors.push({ field: "externalCandidateId", message: "External Candidate ID is missing" });
  else if (externalId.length > 64) errors.push({ field: "externalCandidateId", message: "External Candidate ID is longer than 64 characters" });
  const projectCode = s("projectCode") || ctx.defaultProjectCode || "";
  if (!projectCode) errors.push({ field: "projectCode", message: "Project ID is missing (and the report has no project)" });

  let workDate: Date | null = null;
  const wd = s("workDate");
  if (wd) {
    const d = parseDate(wd);
    if (d === "invalid" || d === null) errors.push({ field: "workDate", message: `Work date "${wd}" is invalid` });
    else workDate = d;
  } else if (ctx.periodEnd) workDate = ctx.periodEnd;
  else errors.push({ field: "workDate", message: "Work date is missing (and the report has no period end)" });

  const values: WorkValues = {};
  for (const f of ["submittedQty", "approvedQty", "rejectedQty", "reworkQty", "finalApprovedQty"] as const) {
    const raw = s(f);
    if (!raw) continue;
    const q = parseQuantity(raw);
    if (q === "invalid") errors.push({ field: f, message: `${REPORT_FIELDS.find((x) => x.field === f)!.label} "${raw}" is not a valid non-negative number` });
    else if (q !== null) values[f] = q;
  }
  const amt = s("clientAmount");
  if (amt) {
    const a = parseAmount(amt);
    if (a === "invalid") errors.push({ field: "clientAmount", message: `Client amount "${amt}" is not a valid amount` });
    else if (a !== null) values.clientAmount = a;
  }
  const st = s("status");
  if (st) {
    const ws = normaliseWorkStatus(st);
    if (!ws) errors.push({ field: "status", message: `Work status "${st}" is not recognised (e.g. Submitted, Approved, Partially Approved, Rework, Rejected, Final Approved, Paid)` });
    else values.status = ws;
  }
  const un = s("unit");
  if (un) {
    const u = parseUnit(un);
    if (u === "invalid") errors.push({ field: "unit", message: `Unit "${un}" must be Hours or Units` });
    else if (u) values.unit = u;
  }
  const ad = s("approvalDate");
  if (ad) {
    const d = parseDate(ad);
    if (d === "invalid" || d === null) errors.push({ field: "approvalDate", message: `Approval date "${ad}" is invalid` });
    else values.approvalDate = d;
  }
  const rem = s("qcRemarks");
  if (rem) values.qcRemarks = rem.slice(0, 2000);
  const taskRef = s("taskRef").slice(0, 100);

  const req = REQUIRED_BY_TYPE[ctx.reportType];
  if (req && values[req as keyof WorkValues] === undefined && !errors.some((e) => e.field === req))
    errors.push({ field: req, message: `${REPORT_FIELDS.find((x) => x.field === req)!.label} is required in a ${ctx.reportType.replace("_", " ").toLowerCase()} report` });
  const hasValue = ["submittedQty", "approvedQty", "rejectedQty", "reworkQty", "finalApprovedQty", "clientAmount", "status"].some((k) => values[k as keyof WorkValues] !== undefined);
  if (!hasValue && !errors.length) errors.push({ field: "row", message: "The row has no quantity, amount or status" });

  if (errors.length) return { ok: false as const, errors, partial: { projectCode, externalId } };
  return { ok: true as const, value: { projectCode, platform: s("platform"), language: s("language"), externalId, workDate, taskRef, values } satisfies ParsedReportRow };
}
