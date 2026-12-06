import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { hashToken } from "@/lib/auth/crypto";
import {
  getActorByToken,
  login,
  registerCandidate,
  registerVendor,
  requestPasswordReset,
  resetPassword,
} from "@/lib/services/auth";
import { changeCandidateStatus } from "@/lib/services/candidates";
import { candidateInput, makeUser, resetDb, seedRefs, vendorInput } from "../helpers";

describe("authentication (database)", () => {
  let refs: Awaited<ReturnType<typeof seedRefs>>;
  beforeAll(async () => {
    await resetDb();
    refs = await seedRefs();
  });

  it("registers a candidate as pending with a CAND ID and a session", async () => {
    const admin = await makeUser("ADMIN");
    const input = candidateInput(refs.en.id, { password: "Secur3pass" });
    const r = await registerCandidate(input, { ip: "t1" });
    expect(r.code).toMatch(/^CAND-\d{4,}$/);
    const actor = await getActorByToken(r.token);
    expect(actor?.role).toBe("CANDIDATE");
    expect(actor?.status).toBe("PENDING");
    expect(actor?.candidateId).toBeTruthy();
    const c = await prisma.candidate.findUniqueOrThrow({ where: { id: actor!.candidateId! } });
    expect(c.status).toBe("PENDING_APPROVAL");
    // Admins were notified
    expect(await prisma.notification.count({ where: { type: "candidate.registered", userId: admin.id } })).toBe(1);
  });

  it("rejects duplicate registration emails", async () => {
    const input = candidateInput(refs.en.id, { password: "Secur3pass" });
    await registerCandidate(input, { ip: "t2" });
    await expect(registerCandidate(input, { ip: "t2" })).rejects.toMatchObject({ status: 409 });
  });

  it("registers a vendor with a VND ID", async () => {
    const r = await registerVendor({ ...vendorInput(), password: "Secur3pass" }, { ip: "t3" });
    expect(r.code).toMatch(/^VND-\d{4,}$/);
  });

  it("logs in with correct credentials and rejects wrong ones", async () => {
    const u = await makeUser("FINANCE", { password: "Corr3ctHorse" });
    const ok = await login({ email: u.email, password: "Corr3ctHorse" }, { ip: "t4" });
    expect((await getActorByToken(ok.token))?.id).toBe(u.id);
    await expect(login({ email: u.email, password: "wrong" }, { ip: "t4" })).rejects.toMatchObject({ status: 401 });
    await expect(login({ email: "nobody@test.local", password: "x" }, { ip: "t4" })).rejects.toMatchObject({ status: 401 });
  });

  it("blocks login for deactivated accounts and revokes their sessions", async () => {
    const admin = await makeUser("ADMIN");
    const input = candidateInput(refs.en.id, { password: "Secur3pass" });
    const reg = await registerCandidate(input, { ip: "t5" });
    const actor = (await getActorByToken(reg.token))!;
    await changeCandidateStatus(admin, actor.candidateId!, { action: "deactivate" });
    expect(await getActorByToken(reg.token)).toBeNull();
    await expect(login({ email: input.email, password: "Secur3pass" }, { ip: "t5" })).rejects.toMatchObject({ status: 403 });
  });

  it("resets a password with a single-use token and revokes sessions", async () => {
    const u = await makeUser("PROJECT_MANAGER", { password: "0ldPassword" });
    const s = await login({ email: u.email, password: "0ldPassword" }, { ip: "t6" });
    await requestPasswordReset({ email: u.email }, { ip: "t6" });
    const rec = await prisma.passwordResetToken.findFirstOrThrow({ where: { userId: u.id } });
    // We only store the hash; simulate the emailed token by inserting a known one.
    const token = "known-reset-token-for-tests-abcdefghijklmnop";
    await prisma.passwordResetToken.update({ where: { id: rec.id }, data: { tokenHash: hashToken(token) } });

    await resetPassword({ token, password: "N3wPassword", confirmPassword: "N3wPassword" });
    expect(await getActorByToken(s.token)).toBeNull();
    await expect(login({ email: u.email, password: "0ldPassword" }, { ip: "t7" })).rejects.toMatchObject({ status: 401 });
    expect((await login({ email: u.email, password: "N3wPassword" }, { ip: "t7" })).user.id).toBe(u.id);
    await expect(resetPassword({ token, password: "An0therPass", confirmPassword: "An0therPass" })).rejects.toMatchObject({ status: 400 });
  });

  it("does not reveal whether an email exists on forgot-password", async () => {
    await expect(requestPasswordReset({ email: "ghost@test.local" }, { ip: "t8" })).resolves.toBeDefined();
    expect(await prisma.passwordResetToken.count({ where: { user: { email: "ghost@test.local" } } })).toBe(0);
  });
});
