import type { RowField } from "../services/assignment-core";

export interface FieldDef {
  field: RowField;
  label: string;
  required: boolean | "unlessDefaultProject";
  hint: string;
  synonyms: string[];
}

/** Template column order and auto-detection synonyms (compared after normalising: lowercase, alphanumerics only). */
export const IMPORT_FIELDS: FieldDef[] = [
  { field: "projectCode", label: "Project ID", required: "unlessDefaultProject", hint: "e.g. TSB-PRJ-0001. Optional if a default project is chosen.", synonyms: ["projectid", "projectcode", "project", "prjid", "tsbprojectid", "tsbproject", "projectno"] },
  { field: "candidateCode", label: "Candidate ID", required: true, hint: "e.g. CAND-0001", synonyms: ["candidateid", "candidatecode", "candid", "candidate", "tsbcandidateid"] },
  { field: "externalCandidateId", label: "External Candidate ID", required: false, hint: "Optional. The candidate's ID on the external platform (e.g. HIN-78291), saved exactly as given", synonyms: ["externalcandidateid", "externalid", "extid", "extcandidateid", "platformid", "platformcandidateid", "workerid", "externaluserid"] },
  { field: "language", label: "Language", required: true, hint: "Language name or ISO code (Hindi / hi). Must be a language of the project.", synonyms: ["language", "lang", "languagename", "languagecode"] },
  { field: "workType", label: "Work Type", required: true, hint: "Must be a work type of the project, e.g. Audio Transcription", synonyms: ["worktype", "tasktype", "type", "work"] },
  { field: "vendorCode", label: "Vendor ID", required: false, hint: "Optional; if given must match the candidate's vendor (e.g. VND-0001)", synonyms: ["vendorid", "vendorcode", "vendor"] },
  { field: "platform", label: "External Platform", required: false, hint: "Optional; defaults to the project's platform", synonyms: ["externalplatform", "platform", "platformname"] },
  { field: "assignmentDate", label: "Assignment Date", required: false, hint: "YYYY-MM-DD (also DD-MM-YYYY). Defaults to today.", synonyms: ["assignmentdate", "assignedon", "assigneddate", "date", "startdate"] },
  { field: "status", label: "Status", required: false, hint: "Assigned (default), Active or Completed", synonyms: ["status", "assignmentstatus"] },
  { field: "candidateRate", label: "Candidate Rate", required: false, hint: "Optional override of the project's candidate rate", synonyms: ["candidaterate"] },
  { field: "vendorRate", label: "Vendor Rate", required: false, hint: "Optional override of the project's vendor rate", synonyms: ["vendorrate"] },
  { field: "clientBillingRate", label: "Client Billing Rate", required: false, hint: "Optional override of the project's client billing rate", synonyms: ["clientbillingrate", "billingrate", "clientrate"] },
];

export type ColumnMapping = Partial<Record<RowField, string | null>>;

export const normaliseHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Auto-detects which file column feeds each field. Exact synonym matches only; each column is used at most once. */
export function detectMapping(headers: string[]): ColumnMapping {
  const used = new Set<string>();
  const mapping: ColumnMapping = {};
  for (const def of IMPORT_FIELDS) {
    const hit = headers.find((h) => !used.has(h) && def.synonyms.includes(normaliseHeader(h)));
    mapping[def.field] = hit ?? null;
    if (hit) used.add(hit);
  }
  return mapping;
}

export function applyMapping(raw: Record<string, string>, mapping: ColumnMapping): Record<string, string> {
  const out: Record<string, string> = {};
  for (const def of IMPORT_FIELDS) {
    const h = mapping[def.field];
    out[def.field] = h ? (raw[h] ?? "").toString().trim() : "";
  }
  return out;
}

/** Returns human-readable problems with a mapping (empty = OK). */
export function mappingProblems(mapping: ColumnMapping, headers: string[], hasDefaultProject: boolean): string[] {
  const problems: string[] = [];
  const seen = new Map<string, string>();
  for (const def of IMPORT_FIELDS) {
    const h = mapping[def.field];
    if (h && !headers.includes(h)) problems.push(`Column "${h}" for ${def.label} is not in the file`);
    if (h) {
      if (seen.has(h)) problems.push(`Column "${h}" is mapped to both ${seen.get(h)} and ${def.label}`);
      seen.set(h, def.label);
    }
    const required = def.required === true || (def.required === "unlessDefaultProject" && !hasDefaultProject);
    if (required && !h) problems.push(`${def.label} must be mapped to a column${def.required === "unlessDefaultProject" ? " (or choose a default project)" : ""}`);
  }
  return problems;
}
