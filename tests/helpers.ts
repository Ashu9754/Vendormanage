import type { Role, UserStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { Actor } from "@/lib/rbac";
import { hashPassword } from "@/lib/auth/crypto";

export async function resetDb() {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} CASCADE`);
  // Sequences are intentionally NOT reset: permanent IDs are never reused.
}

export async function seedRefs() {
  const [en, hi] = await Promise.all([
    prisma.language.create({ data: { name: "English", code: "en" } }),
    prisma.language.create({ data: { name: "Hindi", code: "hi" } }),
  ]);
  const wt = await prisma.workType.create({ data: { name: "Transcription" } });
  const client = await prisma.client.create({ data: { name: "Acme AI" } });
  const platform = await prisma.platform.create({ data: { name: "LabelHub" } });
  return { en, hi, wt, client, platform };
}

let n = 0;
export async function makeUser(role: Role, opts: { status?: UserStatus; password?: string } = {}): Promise<Actor> {
  n++;
  const u = await prisma.user.create({
    data: {
      email: `${role.toLowerCase()}${n}-${Date.now()}@test.local`,
      name: `${role} ${n}`,
      role,
      status: opts.status ?? "ACTIVE",
      passwordHash: await hashPassword(opts.password ?? "Passw0rd!"),
    },
  });
  return { id: u.id, role: u.role, status: u.status, name: u.name, email: u.email, candidateId: null, vendorId: null };
}

/** Re-reads an actor so candidateId/vendorId links are current. */
export async function actorFor(userId: string): Promise<Actor> {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { candidate: true, vendor: true } });
  return { id: u.id, role: u.role, status: u.status, name: u.name, email: u.email, candidateId: u.candidate?.id ?? null, vendorId: u.vendor?.id ?? null };
}

export const candidateInput = (langId: string, extra: Record<string, unknown> = {}) => ({
  fullName: "Asha Verma",
  email: `asha${++n}-${Date.now()}@test.local`,
  mobile: "+91 98765 43210",
  state: "Maharashtra",
  city: "Pune",
  languageIds: [langId],
  skills: ["Transcription"],
  experienceYears: 2,
  bankAccountNumber: "123456789012",
  bankIfsc: "hdfc0001234",
  ...extra,
});

export const vendorInput = (extra: Record<string, unknown> = {}) => ({
  name: `Vendor ${++n}`,
  email: `vendor${n}-${Date.now()}@test.local`,
  contactPerson: "Ravi Kumar",
  mobile: "9876543210",
  address: "12 MG Road, Bengaluru",
  ...extra,
});
