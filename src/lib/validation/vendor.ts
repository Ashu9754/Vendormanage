import { z } from "zod";
import { bankFields, emailField, gstinField, listQuery, mobileField, passwordField, reqText } from "./common";

const selfEditable = {
  contactPerson: reqText("Contact person", 120),
  mobile: mobileField,
  address: reqText("Address", 500),
  ...bankFields,
};

export const vendorCreateSchema = z.object({
  name: reqText("Vendor name", 160),
  email: emailField,
  gstin: gstinField,
  ...selfEditable,
});

export const vendorUpdateSchema = vendorCreateSchema.partial();
export const vendorSelfUpdateSchema = z.object(selfEditable).partial();
export const vendorRegisterSchema = vendorCreateSchema.extend({ password: passwordField });

export const vendorStatusSchema = z.object({
  action: z.enum(["approve", "reject", "activate", "deactivate", "suspend"]),
});

export const vendorListSchema = listQuery.extend({
  status: z.enum(["PENDING_APPROVAL", "ACTIVE", "INACTIVE", "SUSPENDED", "REJECTED"]).optional().catch(undefined),
});

export const vendorTeamSchema = z.object({
  candidateId: z.string().min(1),
  action: z.enum(["add", "remove"]),
});
