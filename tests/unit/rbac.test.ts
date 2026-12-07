import { describe, expect, it } from "vitest";
import { assignableRoles, can, navFor } from "@/lib/rbac";

describe("permissions", () => {
  it("restricts bank details to admin and finance", () => {
    expect(can("ADMIN", "candidate:read_bank")).toBe(true);
    expect(can("FINANCE", "candidate:read_bank")).toBe(true);
    expect(can("PROJECT_MANAGER", "candidate:read_bank")).toBe(false);
    expect(can("VENDOR", "candidate:read_bank")).toBe(false);
  });
  it("lets PMs create projects but not finance", () => {
    expect(can("PROJECT_MANAGER", "project:create")).toBe(true);
    expect(can("FINANCE", "project:create")).toBe(false);
    expect(can("CANDIDATE", "project:create")).toBe(false);
  });
  it("only super admins manage admins", () => {
    expect(assignableRoles("SUPER_ADMIN")).toContain("ADMIN");
    expect(assignableRoles("ADMIN")).not.toContain("ADMIN");
    expect(assignableRoles("ADMIN")).not.toContain("SUPER_ADMIN");
    expect(assignableRoles("FINANCE")).toEqual([]);
  });
  it("builds navigation from permissions", () => {
    const cand = navFor("CANDIDATE").map((i) => i.href);
    expect(cand).toContain("/projects");
    expect(cand).not.toContain("/candidates");
    expect(cand).not.toContain("/users");
    const admin = navFor("ADMIN").map((i) => i.href);
    expect(admin).toEqual(expect.arrayContaining(["/candidates", "/vendors", "/projects", "/users", "/finance"]));
    expect(admin).not.toContain("/audit");
    expect(admin).not.toContain("/settings");
    expect(navFor("SUPER_ADMIN").map((i) => i.href)).toEqual(expect.arrayContaining(["/audit", "/settings", "/users"]));
    expect(navFor("FINANCE").map((i) => i.href)).not.toContain("/users");
  });
  it("gives team payouts to the vendor alone and My Earnings to vendor candidates", () => {
    expect(navFor("VENDOR").map((i) => i.href)).toContain("/team-payouts");
    for (const r of ["SUPER_ADMIN", "ADMIN", "FINANCE", "PROJECT_MANAGER", "CANDIDATE"] as const) expect(navFor(r).map((i) => i.href)).not.toContain("/team-payouts");
    expect(navFor("CANDIDATE", { viaVendor: true }).map((i) => i.href)).toContain("/earnings");
    expect(navFor("CANDIDATE").map((i) => i.href)).not.toContain("/earnings");
  });
  it("separates the owner, operations and money", () => {
    // Owner only: deletion, master data, audit log.
    for (const p of ["candidate:delete", "vendor:delete", "project:delete", "reference:manage", "audit:read"] as const) {
      expect(can("SUPER_ADMIN", p)).toBe(true);
      expect(can("ADMIN", p)).toBe(false);
    }
    // Money moves only through the owner and Finance; Admins can look but not act.
    for (const p of ["finance:manage", "finance:approve", "rates:manage", "payment:manage"] as const) {
      expect(can("SUPER_ADMIN", p)).toBe(true);
      expect(can("FINANCE", p)).toBe(true);
      expect(can("ADMIN", p)).toBe(false);
    }
    expect(can("ADMIN", "finance:view")).toBe(true);
    // Client billing rate and margin: the Super Admin only.
    expect(can("SUPER_ADMIN", "billing:view")).toBe(true);
    for (const r of ["ADMIN", "PROJECT_MANAGER", "FINANCE", "VENDOR", "CANDIDATE"] as const) expect(can(r, "billing:view")).toBe(false);
    // Operations stay with Admins.
    for (const p of ["candidate:approve", "vendor:approve", "project:update_all", "assignment:manage_all", "qc:manage", "user:manage"] as const) {
      expect(can("ADMIN", p)).toBe(true);
    }
  });
});
