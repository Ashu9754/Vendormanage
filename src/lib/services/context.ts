import type { Actor } from "../rbac";
import { can, type Permission } from "../rbac";
import { Forbidden } from "../errors";

export interface RequestMeta {
  ip?: string | null;
  userAgent?: string | null;
}

export function assertCan(actor: Actor, permission: Permission) {
  if (!can(actor.role, permission)) throw Forbidden();
}

/** Restricted, pending or inactive accounts may read their own data but not change anything. */
export function assertCanWrite(actor: Actor) {
  if (actor.status !== "ACTIVE") throw Forbidden("Your account is not active, so changes are not allowed.");
}

export const isAdmin = (a: Actor) => a.role === "SUPER_ADMIN" || a.role === "ADMIN";
export const isInternal = (a: Actor) => ["SUPER_ADMIN", "ADMIN", "PROJECT_MANAGER", "FINANCE"].includes(a.role);

export function paginate(page: number, pageSize: number) {
  return { skip: (page - 1) * pageSize, take: pageSize };
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

export function paged<T>(items: T[], total: number, page: number, pageSize: number): Paged<T> {
  return { items, total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
}
