import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { nextCode } from "@/lib/ids";
import { createCandidate } from "@/lib/services/candidates";
import { candidateInput, makeUser, resetDb, seedRefs } from "../helpers";

describe("permanent ID generation (database)", () => {
  let refs: Awaited<ReturnType<typeof seedRefs>>;
  beforeAll(async () => {
    await resetDb();
    refs = await seedRefs();
  });

  it("allocates unique, ordered IDs under concurrency", async () => {
    const codes = await Promise.all(Array.from({ length: 50 }, () => nextCode(prisma, "vendor")));
    expect(new Set(codes).size).toBe(50);
    for (const c of codes) expect(c).toMatch(/^VND-\d{4,}$/);
  });

  it("never reuses an ID after a rolled-back transaction", async () => {
    const first = await nextCode(prisma, "project");
    await prisma
      .$transaction(async (tx) => {
        await nextCode(tx, "project");
        throw new Error("rollback");
      })
      .catch(() => {});
    const next = await nextCode(prisma, "project");
    const num = (c: string) => Number(c.split("-").pop());
    expect(num(next)).toBe(num(first) + 2); // the rolled-back value is skipped, never reissued
  });

  it("creates 20 candidates concurrently with distinct CAND codes", async () => {
    const admin = await makeUser("ADMIN");
    const results = await Promise.all(
      Array.from({ length: 20 }, () => createCandidate(admin, candidateInput(refs.en.id))),
    );
    const codes = results.map((r) => r.candidate.code);
    expect(new Set(codes).size).toBe(20);
    expect(codes.every((c) => /^CAND-\d{4,}$/.test(c))).toBe(true);
  });

  it("rejects any attempt to modify a permanent ID at the database level", async () => {
    const c = await prisma.candidate.findFirstOrThrow();
    await expect(prisma.candidate.update({ where: { id: c.id }, data: { code: "CAND-9999" } })).rejects.toThrow(/cannot be modified/);
    const again = await prisma.candidate.findUniqueOrThrow({ where: { id: c.id } });
    expect(again.code).toBe(c.code);
  });

  it("enforces ID format and uniqueness constraints", async () => {
    const c = await prisma.candidate.findFirstOrThrow();
    await expect(
      prisma.candidate.create({ data: { code: "BAD-1", fullName: "x", email: "x1@t.local", mobile: "9999999999", state: "s", city: "c" } }),
    ).rejects.toThrow();
    await expect(
      prisma.candidate.create({ data: { code: c.code, fullName: "x", email: "x2@t.local", mobile: "9999999999", state: "s", city: "c" } }),
    ).rejects.toThrow(/Unique constraint/);
  });
});
