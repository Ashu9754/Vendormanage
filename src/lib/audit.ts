import type { Prisma } from "@prisma/client";
import type { Db } from "./db";

const REDACT = new Set(["passwordHash", "password", "bankAccountNumber", "accountNumber", "bankIfsc", "upiId", "tokenHash", "token", "transactionReference"]);

function clean(v: unknown): Prisma.InputJsonValue | undefined {
  if (v === undefined || v === null) return undefined;
  return JSON.parse(
    JSON.stringify(v, (k, val) => {
      if (REDACT.has(k)) return val ? "[redacted]" : val;
      if (typeof val === "bigint") return val.toString();
      return val;
    }),
  );
}

export async function audit(
  db: Db,
  entry: {
    actorId?: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    before?: unknown;
    after?: unknown;
    ipAddress?: string | null;
  },
) {
  await db.auditLog.create({
    data: {
      actorId: entry.actorId ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      before: clean(entry.before),
      after: clean(entry.after),
      ipAddress: entry.ipAddress ?? null,
    },
  });
}
