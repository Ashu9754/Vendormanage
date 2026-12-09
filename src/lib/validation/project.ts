import { z } from "zod";
import { dateField, idList, listQuery, money, optText, reqText } from "./common";

export const PROJECT_STATUSES = ["DRAFT", "ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED", "ARCHIVED"] as const;
export type ProjectStatusT = (typeof PROJECT_STATUSES)[number];

/** Allowed lifecycle transitions. ARCHIVED is terminal. */
export const PROJECT_TRANSITIONS: Record<ProjectStatusT, ProjectStatusT[]> = {
  DRAFT: ["ACTIVE", "CANCELLED", "ARCHIVED"],
  ACTIVE: ["ON_HOLD", "COMPLETED", "CANCELLED"],
  ON_HOLD: ["ACTIVE", "CANCELLED"],
  COMPLETED: ["ACTIVE", "ARCHIVED"],
  CANCELLED: ["ARCHIVED"],
  ARCHIVED: [],
};

const fields = {
  name: reqText("Project name", 160),
  clientId: reqText("Client", 40),
  platformId: optText(40),
  category: reqText("Category", 80),
  description: optText(5000),
  instructions: optText(20000),
  languageIds: idList("language", 1),
  workTypeIds: idList("work type", 1),
  startDate: dateField,
  endDate: dateField,
  currency: z.string().trim().toUpperCase().length(3, "Use a 3-letter currency code").default("INR"),
  candidateRate: money("Candidate rate"),
  vendorRate: money("Vendor rate"),
  clientBillingRate: money("Client billing rate"),
  managerIds: idList("project manager", 1),
};

const datesOrdered = (d: { startDate?: Date | null; endDate?: Date | null }) =>
  !d.startDate || !d.endDate || d.endDate >= d.startDate;

export const projectCreateSchema = z
  .object({ ...fields, status: z.enum(["DRAFT", "ACTIVE"]).default("DRAFT") })
  .refine(datesOrdered, { message: "End date must be on or after start date", path: ["endDate"] });

export const projectUpdateSchema = z
  .object(fields)
  .partial()
  .refine(datesOrdered, { message: "End date must be on or after start date", path: ["endDate"] });

export const projectStatusSchema = z.object({ status: z.enum(PROJECT_STATUSES) });

export const projectListSchema = listQuery.extend({
  status: z.enum(PROJECT_STATUSES).optional().catch(undefined),
  clientId: z.string().optional().transform((v) => v || undefined),
});

export const vendorAssignSchema = z.object({ vendorId: reqText("Vendor", 40) });
const optRate = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((v) => (v === null || v === undefined || v === "" ? "" : String(v)));

export const candidateAssignSchema = z.object({
  candidateId: reqText("Candidate", 40),
  languageId: reqText("Language", 40),
  workTypeId: reqText("Work type", 40),
  platformId: z.string().trim().max(40).nullish().transform((v) => v || ""),
  // Optional; stored exactly as the admin enters it.
  externalCandidateId: z.string().trim().max(64, "External candidate ID is too long (max 64)").nullish().transform((v) => v || ""),
  assignmentDate: z.string().trim().max(10).nullish().transform((v) => v || ""),
  startDate: dateField,
  endDate: dateField,
  candidateRate: optRate,
  vendorRate: optRate,
  clientBillingRate: optRate,
});
export const assignmentStatusSchema = z.object({ status: z.enum(["ASSIGNED", "ACTIVE", "COMPLETED", "REMOVED"]) });
