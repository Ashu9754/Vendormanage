import { z } from "zod";
import { bankFields, emailField, idList, mobileField, optText, passwordField, reqText, upiField, listQuery } from "./common";

const skills = z
  .array(z.string().trim().min(1).max(60))
  .max(50)
  .default([])
  .transform((a) => [...new Set(a)]);

const profile = {
  fullName: reqText("Full name", 120),
  mobile: mobileField,
  state: reqText("State", 80),
  city: reqText("City", 80),
  languageIds: idList("preferred language", 1),
  skills,
  experienceYears: z.coerce.number({ error: "Experience must be a number" }).min(0).max(60).default(0),
  ...bankFields,
  upiId: upiField,
};

export const candidateCreateSchema = z.object({
  ...profile,
  email: emailField,
  vendorId: optText(40),
});

export const candidateUpdateSchema = candidateCreateSchema.partial();

/** What a candidate may change on their own profile. */
export const candidateSelfUpdateSchema = z.object(profile).partial();

export const candidateRegisterSchema = candidateCreateSchema.extend({ password: passwordField });

export const candidateStatusSchema = z.object({
  action: z.enum(["approve", "reject", "activate", "deactivate", "restrict"]),
  reason: optText(500),
});

export const candidateListSchema = listQuery.extend({
  status: z.enum(["PENDING_APPROVAL", "ACTIVE", "INACTIVE", "RESTRICTED", "REJECTED"]).optional().catch(undefined),
  vendorId: z.string().optional().transform((v) => v || undefined),
  languageId: z.string().optional().transform((v) => v || undefined),
  state: z.string().trim().optional().transform((v) => v || undefined),
});

export type CandidateCreateInput = z.infer<typeof candidateCreateSchema>;
export type CandidateUpdateInput = z.infer<typeof candidateUpdateSchema>;
