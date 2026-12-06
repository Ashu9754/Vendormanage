import { z } from "zod";

/** Optional text: blank → null. `undefined` (key absent) means "leave unchanged" in updates. */
export const optText = (max = 500) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const reqText = (label: string, max = 200) =>
  z.string({ error: `${label} is required` }).trim().min(1, `${label} is required`).max(max);

export const emailField = z
  .string({ error: "Email is required" })
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address"));

export const mobileField = z
  .string({ error: "Mobile number is required" })
  .transform((v) => v.replace(/[\s-]/g, ""))
  .pipe(z.string().regex(/^\+?[0-9]{10,15}$/, "Enter a valid mobile number (10–15 digits)"));

export const passwordField = z
  .string({ error: "Password is required" })
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password is too long")
  // bcrypt ignores everything after 72 bytes, so a longer password would be silently shortened.
  .refine((v) => new TextEncoder().encode(v).length <= 72, "Password is too long (at most 72 bytes)")
  .regex(/[A-Za-z]/, "Password must contain a letter")
  .regex(/[0-9]/, "Password must contain a number");

const optPattern = (re: RegExp, msg: string, upper = false) =>
  z
    .string()
    .trim()
    .nullish()
    .transform((v) => (v ? (upper ? v.toUpperCase() : v) : null))
    .refine((v) => v === null || re.test(v), msg);

export const bankFields = {
  bankAccountName: optText(120),
  bankAccountNumber: optPattern(/^[0-9]{9,18}$/, "Account number must be 9–18 digits"),
  bankIfsc: optPattern(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Enter a valid IFSC code (e.g. HDFC0001234)", true),
  bankName: optText(120),
};

export const upiField = optPattern(/^[\w.-]{2,256}@[a-zA-Z]{2,64}$/, "Enter a valid UPI ID (e.g. name@bank)");

export const gstinField = optPattern(
  /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/,
  "Enter a valid 15-character GSTIN",
  true,
);

export const idList = (label: string, min = 0) =>
  z
    .array(z.string().min(1))
    .default([])
    .transform((a) => [...new Set(a)])
    .refine((a) => a.length >= min, `Select at least ${min} ${label}`);

export const dateField = z
  .string()
  .trim()
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use YYYY-MM-DD")
  .transform((v) => (v ? new Date(`${v}T00:00:00.000Z`) : null));

export const money = (label: string) =>
  z.coerce
    .number({ error: `${label} must be a number` })
    .min(0, `${label} cannot be negative`)
    .max(9_999_999_999, `${label} is too large`)
    .transform((n) => Math.round(n * 100) / 100);

export const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional().transform((v) => v || undefined),
});

export type ListQuery = z.infer<typeof listQuery>;
