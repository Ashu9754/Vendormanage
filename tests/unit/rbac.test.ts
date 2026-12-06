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
    expect(admin).toEqual(expect.arrayContaining(["/candidates", "/vendors", "/projects", "/users", "/audit"]));
    expect(navFor("FINANCE").map((i) => i.href)).not.toContain("/users");
  });
});
