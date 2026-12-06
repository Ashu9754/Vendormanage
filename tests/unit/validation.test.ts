import { describe, expect, it } from "vitest";
import { candidateCreateSchema } from "@/lib/validation/candidate";
import { vendorCreateSchema } from "@/lib/validation/vendor";
import { projectCreateSchema } from "@/lib/validation/project";
import { passwordField } from "@/lib/validation/common";

const cand = { fullName: "A", email: "A@Example.com ", mobile: "98765 43210", state: "KA", city: "Blr", languageIds: ["l1"] };

describe("validation", () => {
  it("normalises candidate input", () => {
    const r = candidateCreateSchema.parse({ ...cand, bankIfsc: "hdfc0001234", skills: ["x", "x"] });
    expect(r.email).toBe("a@example.com");
    expect(r.mobile).toBe("9876543210");
    expect(r.bankIfsc).toBe("HDFC0001234");
    expect(r.skills).toEqual(["x"]);
  });
  it("rejects bad mobile, IFSC and missing languages", () => {
    expect(candidateCreateSchema.safeParse({ ...cand, mobile: "123" }).success).toBe(false);
    expect(candidateCreateSchema.safeParse({ ...cand, bankIfsc: "BAD" }).success).toBe(false);
    expect(candidateCreateSchema.safeParse({ ...cand, languageIds: [] }).success).toBe(false);
  });
  it("validates GSTIN format", () => {
    const v = { name: "V", email: "v@x.com", contactPerson: "C", mobile: "9876543210", address: "addr" };
    expect(vendorCreateSchema.safeParse({ ...v, gstin: "27AAPFU0939F1ZV" }).success).toBe(true);
    expect(vendorCreateSchema.safeParse({ ...v, gstin: "12345" }).success).toBe(false);
    expect(vendorCreateSchema.parse({ ...v, gstin: "" }).gstin).toBeNull();
  });
  it("enforces password strength", () => {
    expect(passwordField.safeParse("short1").success).toBe(false);
    expect(passwordField.safeParse("allletters").success).toBe(false);
    expect(passwordField.safeParse("Passw0rd!").success).toBe(true);
  });
  it("refuses passwords that bcrypt would silently cut at 72 bytes", () => {
    expect(passwordField.safeParse("a1" + "x".repeat(70)).success).toBe(true); // 72 bytes
    expect(passwordField.safeParse("a1" + "x".repeat(71)).success).toBe(false); // 73 bytes
    expect(passwordField.safeParse("a1" + "é".repeat(36)).success).toBe(false); // 38 chars, 74 bytes
  });
  it("rejects end date before start date and negative rates", () => {
    const p = { name: "P", clientId: "c", category: "Audio", languageIds: ["l"], workTypeIds: ["w"], managerIds: ["u"], candidateRate: 1, vendorRate: 2, clientBillingRate: 3 };
    expect(projectCreateSchema.safeParse({ ...p, startDate: "2026-05-10", endDate: "2026-05-01" }).success).toBe(false);
    expect(projectCreateSchema.safeParse({ ...p, candidateRate: -1 }).success).toBe(false);
    const ok = projectCreateSchema.parse({ ...p, candidateRate: "12.345" });
    expect(ok.candidateRate).toBe(12.35);
    expect(ok.status).toBe("DRAFT");
  });
});
