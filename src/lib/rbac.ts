import type { Role, UserStatus } from "@prisma/client";

export const ROLES: Role[] = ["SUPER_ADMIN", "ADMIN", "PROJECT_MANAGER", "FINANCE", "VENDOR", "CANDIDATE"];

export const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: "Super Admin",
  ADMIN: "Admin",
  PROJECT_MANAGER: "Project Manager",
  FINANCE: "Finance Team",
  VENDOR: "Vendor Partner",
  CANDIDATE: "Candidate",
};

export const INTERNAL_ROLES: Role[] = ["SUPER_ADMIN", "ADMIN", "PROJECT_MANAGER", "FINANCE"];

export type Permission =
  | "user:manage"
  | "user:manage_admins"
  | "candidate:read_all"
  | "candidate:create"
  | "candidate:update"
  | "candidate:approve"
  | "candidate:delete"
  | "candidate:read_bank"
  | "vendor:read_all"
  | "vendor:create"
  | "vendor:update"
  | "vendor:approve"
  | "vendor:delete"
  | "vendor:read_bank"
  | "project:read_all"
  | "project:create"
  | "project:update_all"
  | "project:delete"
  | "assignment:manage_all"
  | "assignment:import"
  | "mapping:manage"
  | "reports:import"
  | "work:read_all"
  | "qc:manage"
  | "payment:manage"
  | "reference:manage"
  | "audit:read"
  | "finance:view"
  | "finance:manage"
  | "finance:approve"
  | "rates:manage"
  | "billing:view";

const A: Role[] = ["SUPER_ADMIN", "ADMIN"];
/** Owner-only: deletion, master data, the audit log. */
const OWNER: Role[] = ["SUPER_ADMIN"];
/** Moving money: the owner and the Finance team. Admins run operations and can only view finance. */
const MONEY: Role[] = ["SUPER_ADMIN", "FINANCE"];

export const PERMISSIONS: Record<Permission, Role[]> = {
  "user:manage": A,
  "user:manage_admins": ["SUPER_ADMIN"],
  "candidate:read_all": [...A, "PROJECT_MANAGER", "FINANCE"],
  "candidate:create": [...A, "VENDOR"],
  "candidate:update": A,
  "candidate:approve": A,
  "candidate:delete": OWNER,
  "candidate:read_bank": [...A, "FINANCE"],
  "vendor:read_all": [...A, "PROJECT_MANAGER", "FINANCE"],
  "vendor:create": A,
  "vendor:update": A,
  "vendor:approve": A,
  "vendor:delete": OWNER,
  "vendor:read_bank": [...A, "FINANCE"],
  "project:read_all": [...A, "FINANCE"],
  "project:create": [...A, "PROJECT_MANAGER"],
  "project:update_all": A,
  "project:delete": OWNER,
  "assignment:manage_all": A,
  "assignment:import": [...A, "PROJECT_MANAGER"],
  "mapping:manage": [...A, "PROJECT_MANAGER"],
  "reports:import": [...A, "PROJECT_MANAGER"],
  "work:read_all": [...A, "FINANCE"],
  "qc:manage": [...A, "PROJECT_MANAGER"],
  "payment:manage": MONEY,
  "reference:manage": OWNER,
  "audit:read": OWNER,
  "finance:view": [...A, "FINANCE"],
  "finance:manage": MONEY,
  "finance:approve": MONEY,
  "rates:manage": MONEY,
  // What TSB bills the client, and therefore TSB's margin: the owner only.
  "billing:view": OWNER,
};

export function can(role: Role, permission: Permission): boolean {
  return PERMISSIONS[permission].includes(role);
}

/** Actor = the authenticated user performing an action. */
export interface Actor {
  id: string;
  role: Role;
  status: UserStatus;
  name: string;
  email: string;
  candidateId: string | null;
  vendorId: string | null;
}

/** Roles each role may create/administer from the Users screen. */
export function assignableRoles(role: Role): Role[] {
  if (role === "SUPER_ADMIN") return ["SUPER_ADMIN", "ADMIN", "PROJECT_MANAGER", "FINANCE"];
  if (role === "ADMIN") return ["PROJECT_MANAGER", "FINANCE"];
  return [];
}

export interface NavItem {
  href: string;
  label: string;
  icon: string;
}

/**
 * Permission-based navigation: only links the role can actually use.
 * `viaVendor`: the candidate is paid by a vendor partner (gets My Earnings).
 */
export function navFor(role: Role, opts: { viaVendor?: boolean } = {}): NavItem[] {
  const items: NavItem[] = [{ href: "/dashboard", label: "Dashboard", icon: "dashboard" }];
  if (can(role, "project:read_all") || role === "PROJECT_MANAGER" || role === "VENDOR" || role === "CANDIDATE")
    items.push({ href: "/projects", label: role === "CANDIDATE" ? "My Projects" : "Projects", icon: "projects" });
  if (can(role, "assignment:import")) items.push({ href: "/projects/bulk", label: "Bulk Assignment", icon: "upload" });
  items.push({ href: "/work", label: role === "CANDIDATE" ? "My Work" : "Work & QC", icon: "work" });
  if (can(role, "reports:import")) items.push({ href: "/reports", label: "Report Import", icon: "reports" });
  if (can(role, "mapping:manage")) items.push({ href: "/external-ids", label: "External IDs", icon: "link" });
  if (can(role, "candidate:read_all") || role === "VENDOR")
    items.push({ href: "/candidates", label: role === "VENDOR" ? "My Team" : "Candidates", icon: "candidates" });
  // The vendor pays its own team; TSB roles have no access to these screens.
  if (role === "VENDOR") items.push({ href: "/team-payouts", label: "Team Payouts", icon: "finance" });
  if (role === "CANDIDATE" && opts.viaVendor) items.push({ href: "/earnings", label: "My Earnings", icon: "finance" });
  if (can(role, "vendor:read_all")) items.push({ href: "/vendors", label: "Vendors", icon: "vendors" });
  if (can(role, "finance:view")) items.push({ href: "/finance", label: "Finance", icon: "finance" });
  if (role !== "CANDIDATE") items.push({ href: "/analytics", label: "Reports & Exports", icon: "audit" });
  if (can(role, "user:manage")) items.push({ href: "/users", label: "Users", icon: "users" });
  if (can(role, "reference:manage")) items.push({ href: "/settings", label: "Master Data", icon: "settings" });
  if (can(role, "audit:read")) items.push({ href: "/audit", label: "Audit Log", icon: "audit" });
  items.push({ href: "/profile", label: "My Profile", icon: "profile" });
  return items;
}
