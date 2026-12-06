import { z } from "zod";
import { emailField, listQuery, passwordField, reqText } from "./common";

export const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1, "Password is required").max(128),
});

export const forgotPasswordSchema = z.object({ email: emailField });

export const resetPasswordSchema = z
  .object({ token: z.string().min(20, "Invalid reset link"), password: passwordField, confirmPassword: z.string() })
  .refine((d) => d.password === d.confirmPassword, { message: "Passwords do not match", path: ["confirmPassword"] });

export const changePasswordSchema = z
  .object({ currentPassword: z.string().min(1, "Current password is required"), password: passwordField, confirmPassword: z.string() })
  .refine((d) => d.password === d.confirmPassword, { message: "Passwords do not match", path: ["confirmPassword"] });

export const userCreateSchema = z.object({
  name: reqText("Name", 120),
  email: emailField,
  role: z.enum(["SUPER_ADMIN", "ADMIN", "PROJECT_MANAGER", "FINANCE"]),
});

export const userUpdateSchema = z.object({
  name: reqText("Name", 120).optional(),
  role: z.enum(["SUPER_ADMIN", "ADMIN", "PROJECT_MANAGER", "FINANCE"]).optional(),
  status: z.enum(["ACTIVE", "INACTIVE", "RESTRICTED"]).optional(),
});

export const userListSchema = listQuery.extend({
  role: z.enum(["SUPER_ADMIN", "ADMIN", "PROJECT_MANAGER", "FINANCE", "VENDOR", "CANDIDATE"]).optional().catch(undefined),
});

export const referenceSchema = z.object({
  kind: z.enum(["client", "platform", "language", "workType"]),
  name: reqText("Name", 120),
  code: z.string().trim().max(10).optional(),
  contactName: z.string().trim().max(120).optional(),
  contactEmail: z.string().trim().max(200).optional(),
  website: z.string().trim().max(300).optional(),
});
