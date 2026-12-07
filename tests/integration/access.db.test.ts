import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import type { Actor } from "@/lib/rbac";
import { createCandidate, getCandidate, listCandidates, updateCandidate } from "@/lib/services/candidates";
import { createVendor, getVendor, listVendors } from "@/lib/services/vendors";
import { assignCandidate, assignVendor, changeProjectStatus, createProject, getProject, listProjects, updateProject } from "@/lib/services/projects";
import { createUser, updateUser } from "@/lib/services/users";
import { actorFor, candidateInput, makeUser, resetDb, seedRefs, vendorInput } from "../helpers";

describe("role-based access control (database)", () => {
  let refs: Awaited<ReturnType<typeof seedRefs>>;
  let admin: Actor, pm: Actor, otherPm: Actor, finance: Actor, vendorA: Actor, vendorB: Actor, candA: Actor, candB: Actor;
  let projectId: string;

  beforeAll(async () => {
    await resetDb();
    refs = await seedRefs();
    admin = await makeUser("ADMIN");
    pm = await makeUser("PROJECT_MANAGER");
    otherPm = await makeUser("PROJECT_MANAGER");
    finance = await makeUser("FINANCE");

    const va = await createVendor(admin, vendorInput());
    const vb = await createVendor(admin, vendorInput());
    const { prisma } = await import("@/lib/db");
    const vaRow = await prisma.vendor.findUniqueOrThrow({ where: { id: va.vendor.id } });
    const vbRow = await prisma.vendor.findUniqueOrThrow({ where: { id: vb.vendor.id } });
    vendorA = await actorFor(vaRow.userId!);
    vendorB = await actorFor(vbRow.userId!);

    const ca = await createCandidate(admin, candidateInput(refs.en.id, { vendorId: va.vendor.id }));
    const cb = await createCandidate(admin, candidateInput(refs.hi.id, { vendorId: vb.vendor.id }));
    candA = await actorFor((await prisma.candidate.findUniqueOrThrow({ where: { id: ca.candidate.id } })).userId!);
    candB = await actorFor((await prisma.candidate.findUniqueOrThrow({ where: { id: cb.candidate.id } })).userId!);

    const p = await createProject(pm, {
      name: "Hindi ASR",
      clientId: refs.client.id,
      platformId: refs.platform.id,
      category: "Speech",
      languageIds: [refs.hi.id],
      workTypeIds: [refs.wt.id],
      managerIds: [],
      candidateRate: 100,
      vendorRate: 150,
      clientBillingRate: 220,
      status: "ACTIVE",
    });
    projectId = p.id;
    await assignVendor(pm, projectId, { vendorId: va.vendor.id });
    await assignCandidate(pm, projectId, { candidateId: candA.candidateId, languageId: refs.hi.id, workTypeId: refs.wt.id, externalCandidateId: "HIN-1001" });
  });

  it("vendors see only their own team and their own vendor record", async () => {
    const list = await listCandidates(vendorA, {});
    expect(list.items.map((c) => c.id)).toEqual([candA.candidateId]);
    await expect(getCandidate(vendorA, candB.candidateId!)).rejects.toMatchObject({ status: 404 });
    expect((await listVendors(vendorA, {})).items.map((v) => v.id)).toEqual([vendorA.vendorId]);
    await expect(getVendor(vendorA, vendorB.vendorId!)).rejects.toMatchObject({ status: 404 });
  });

  it("candidates can read only their own profile and cannot list vendors", async () => {
    expect((await getCandidate(candA, candA.candidateId!)).id).toBe(candA.candidateId);
    await expect(getCandidate(candA, candB.candidateId!)).rejects.toMatchObject({ status: 404 });
    expect((await listVendors(candA, {})).total).toBe(0);
  });

  it("hides bank details from PMs but shows them to finance, the candidate and the vendor that pays them", async () => {
    expect((await getCandidate(pm, candA.candidateId!)).bank).toBeNull();
    // The vendor pays its own team, so it sees its own team member's bank details.
    expect((await getCandidate(vendorA, candA.candidateId!)).bank?.bankAccountNumber).toBe("123456789012");
    expect((await getCandidate(finance, candA.candidateId!)).bank?.bankAccountNumber).toBe("123456789012");
    expect((await getCandidate(candA, candA.candidateId!)).bank?.bankAccountNumber).toBe("123456789012");
  });

  it("PMs see only projects they manage", async () => {
    expect((await listProjects(pm, {})).total).toBe(1);
    expect((await listProjects(otherPm, {})).total).toBe(0);
    await expect(getProject(otherPm, projectId)).rejects.toMatchObject({ status: 404 });
  });

  it("masks rates by role", async () => {
    // candA is vendor A's team member: TSB's candidate rate does not apply to them (vendor A sets their pay).
    const asCand = await getProject(candA, projectId);
    expect(asCand.candidateRate).toBeNull();
    expect(asCand.candidateAssignments[0]).toMatchObject({ rateSetByVendor: true, candidateRate: null });
    expect(asCand.vendorRate).toBeNull();
    expect(asCand.clientBillingRate).toBeNull();
    const asVendor = await getProject(vendorA, projectId);
    expect(asVendor.vendorRate).toBe("150");
    expect(asVendor.candidateRate).toBeNull();
    expect(asVendor.clientBillingRate).toBeNull();
    // The client billing rate (and so the margin) is the Super Admin's only.
    for (const staff of [admin, pm, finance]) expect((await getProject(staff, projectId)).clientBillingRate).toBeNull();
    const owner = await makeUser("SUPER_ADMIN");
    // The PM created the project: its client rate starts at 0 and a PM cannot change it.
    expect((await getProject(owner, projectId)).clientBillingRate).toBe("0");
    await updateProject(pm, projectId, { clientBillingRate: 999 });
    expect((await getProject(owner, projectId)).clientBillingRate).toBe("0");
    await updateProject(owner, projectId, { clientBillingRate: 220 });
    expect((await getProject(owner, projectId)).clientBillingRate).toBe("220");
    expect((await getProject(admin, projectId)).clientBillingRate).toBeNull();
  });

  it("unassigned candidates and vendors cannot see the project", async () => {
    await expect(getProject(candB, projectId)).rejects.toMatchObject({ status: 404 });
    await expect(getProject(vendorB, projectId)).rejects.toMatchObject({ status: 404 });
  });

  it("blocks unauthorised writes", async () => {
    await expect(createProject(finance, {})).rejects.toMatchObject({ status: 403 });
    await expect(createVendor(pm, vendorInput())).rejects.toMatchObject({ status: 403 });
    await expect(changeProjectStatus(otherPm, projectId, { status: "ON_HOLD" })).rejects.toMatchObject({ status: 404 });
    await expect(updateCandidate(candA, candB.candidateId!, { city: "X" })).rejects.toMatchObject({ status: 404 });
    // Candidates cannot change protected fields on their own profile (email / vendor are stripped by schema)
    const self = await updateCandidate(candA, candA.candidateId!, { city: "Nagpur", email: "hacker@x.com", vendorId: null });
    expect(self.city).toBe("Nagpur");
    expect(self.email).not.toBe("hacker@x.com");
    expect(self.vendor?.id).toBe(vendorA.vendorId);
  });

  it("enforces role hierarchy for user management", async () => {
    await expect(createUser(admin, { name: "X", email: "x-admin@test.local", role: "ADMIN" })).rejects.toMatchObject({ status: 403 });
    const { user } = await createUser(admin, { name: "Fin", email: "fin2@test.local", role: "FINANCE" });
    expect(user.role).toBe("FINANCE");
    await expect(updateUser(admin, admin.id, { status: "INACTIVE" })).rejects.toMatchObject({ status: 400 });
    await expect(createUser(pm, { name: "Y", email: "y@test.local", role: "FINANCE" })).rejects.toMatchObject({ status: 403 });
  });

  it("vendors add candidates to their own team only, active without approval", async () => {
    const vendorBRow = vendorB.vendorId;
    const { candidate } = await createCandidate(vendorA, candidateInput(refs.en.id, { vendorId: vendorBRow }));
    expect(candidate.vendor?.id).toBe(vendorA.vendorId);
    expect(candidate.status).toBe("ACTIVE");
    const user = await prisma.user.findFirstOrThrow({ where: { candidate: { id: candidate.id } } });
    expect(user.status).toBe("ACTIVE");
    expect(await prisma.notification.count({ where: { userId: admin.id, title: { contains: candidate.fullName } } })).toBe(1); // admins are told, not asked
  });
});
