import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import type { Actor } from "@/lib/rbac";
import { changeCandidateStatus, createCandidate } from "@/lib/services/candidates";
import { createVendor } from "@/lib/services/vendors";
import {
  assignCandidate,
  assignVendor,
  changeProjectStatus,
  createProject,
  deleteProject,
  getProject,
  setCandidateAssignmentStatus,
  updateProject,
} from "@/lib/services/projects";
import { candidateInput, makeUser, resetDb, seedRefs, vendorInput } from "../helpers";

describe("projects & assignments (database)", () => {
  let refs: Awaited<ReturnType<typeof seedRefs>>;
  let admin: Actor;
  const base = () => ({
    name: "Tamil OCR",
    clientId: refs.client.id,
    platformId: refs.platform.id,
    category: "Vision",
    languageIds: [refs.en.id, refs.hi.id],
    workTypeIds: [refs.wt.id],
    managerIds: [admin.id],
    candidateRate: 10,
    vendorRate: 12,
    clientBillingRate: 20,
  });

  beforeAll(async () => {
    await resetDb();
    refs = await seedRefs();
    admin = await makeUser("ADMIN");
  });

  it("creates a project with TSB-PRJ ID, multiple languages and managers", async () => {
    const pm = await makeUser("PROJECT_MANAGER");
    const p = await createProject(admin, { ...base(), managerIds: [pm.id, admin.id], startDate: "2026-01-01", endDate: "2026-03-31" });
    expect(p.code).toMatch(/^TSB-PRJ-\d{4,}$/);
    expect(p.status).toBe("DRAFT");
    expect(p.languages).toHaveLength(2);
    expect(p.managers[0]).toMatchObject({ id: pm.id, isPrimary: true });
  });

  it("rejects invalid managers and unknown references", async () => {
    const fin = await makeUser("FINANCE");
    await expect(createProject(admin, { ...base(), managerIds: [fin.id] })).rejects.toMatchObject({ status: 400 });
    await expect(createProject(admin, { ...base(), clientId: "nope" })).rejects.toMatchObject({ status: 400 });
  });

  it("follows the status lifecycle", async () => {
    const p = await createProject(admin, base());
    await expect(changeProjectStatus(admin, p.id, { status: "COMPLETED" })).rejects.toMatchObject({ status: 400 });
    expect((await changeProjectStatus(admin, p.id, { status: "ACTIVE" })).status).toBe("ACTIVE");
    expect((await changeProjectStatus(admin, p.id, { status: "ON_HOLD" })).status).toBe("ON_HOLD");
    expect((await changeProjectStatus(admin, p.id, { status: "CANCELLED" })).status).toBe("CANCELLED");
    expect((await changeProjectStatus(admin, p.id, { status: "ARCHIVED" })).status).toBe("ARCHIVED");
    await expect(updateProject(admin, p.id, { name: "x" })).rejects.toMatchObject({ status: 400 });
    await expect(changeProjectStatus(admin, p.id, { status: "ACTIVE" })).rejects.toMatchObject({ status: 400 });
  });

  it("assigns candidates with ASN IDs and enforces assignment rules", async () => {
    const p = await createProject(admin, { ...base(), status: "ACTIVE" });
    const { vendor } = await createVendor(admin, vendorInput());
    const { candidate: free } = await createCandidate(admin, candidateInput(refs.en.id));
    const { candidate: viaVendor } = await createCandidate(admin, candidateInput(refs.en.id, { vendorId: vendor.id }));
    const { candidate: pending } = await createCandidate(admin, candidateInput(refs.en.id));
    await changeCandidateStatus(admin, pending.id, { action: "deactivate" });

    const asg = (candidateId: string, ext: string) => ({ candidateId, languageId: refs.en.id, workTypeId: refs.wt.id, externalCandidateId: ext });
    const a = await assignCandidate(admin, p.id, asg(free.id, "EXT-1"));
    expect(a.code).toMatch(/^ASN-\d{5}$/);
    await expect(assignCandidate(admin, p.id, asg(free.id, "EXT-1"))).rejects.toMatchObject({ status: 400 });
    await expect(assignCandidate(admin, p.id, asg(pending.id, "EXT-2"))).rejects.toMatchObject({ status: 400 });
    // Vendor candidate requires the vendor on the project first
    await expect(assignCandidate(admin, p.id, asg(viaVendor.id, "EXT-3"))).rejects.toMatchObject({ status: 400 });
    await assignVendor(admin, p.id, { vendorId: vendor.id });
    const b = await assignCandidate(admin, p.id, asg(viaVendor.id, "EXT-3"));
    expect(b.vendorId).toBe(vendor.id);

    // Removing then re-adding keeps the original permanent assignment ID
    await setCandidateAssignmentStatus(admin, p.id, a.id, { status: "REMOVED" });
    const again = await assignCandidate(admin, p.id, asg(free.id, "EXT-1"));
    expect(again.code).toBe(a.code);

    const detail = await getProject(admin, p.id);
    expect(detail.candidateAssignments).toHaveLength(2);
    expect(detail.vendorAssignments).toHaveLength(1);
  });

  it("makes the external ID optional and stores it exactly as the admin gives it", async () => {
    const p = await createProject(admin, { ...base(), status: "ACTIVE" });
    const { candidate: c1 } = await createCandidate(admin, candidateInput(refs.en.id));
    const { candidate: c2 } = await createCandidate(admin, candidateInput(refs.en.id));
    const asg = (candidateId: string, ext?: string) => ({ candidateId, languageId: refs.en.id, workTypeId: refs.wt.id, ...(ext !== undefined ? { externalCandidateId: ext } : {}) });
    // No external ID: allowed, and several assignments may have none.
    const a = await assignCandidate(admin, p.id, asg(c1.id));
    const b = await assignCandidate(admin, p.id, asg(c2.id, ""));
    for (const x of [a, b]) expect((await prisma.candidateAssignment.findUniqueOrThrow({ where: { id: x.id } })).externalCandidateId).toBeNull();
    expect(await prisma.externalIdMappingHistory.count({ where: { assignmentId: { in: [a.id, b.id] } } })).toBe(0);
    // The same candidate, language and work type cannot be assigned twice, ID or not.
    await expect(assignCandidate(admin, p.id, asg(c1.id))).rejects.toMatchObject({ status: 400 });
    // Any admin-given ID is kept as typed (spaces and symbols included).
    const { candidate: c3 } = await createCandidate(admin, candidateInput(refs.en.id));
    const c = await assignCandidate(admin, p.id, asg(c3.id, "Worker 42 @Acme"));
    expect((await prisma.candidateAssignment.findUniqueOrThrow({ where: { id: c.id } })).externalCandidateId).toBe("Worker 42 @Acme");
    await expect(assignCandidate(admin, p.id, asg(c1.id, "x".repeat(65)))).rejects.toMatchObject({ status: 400 });
  });

  it("only deletes unused drafts, and only the Super Admin deletes", async () => {
    const owner = await makeUser("SUPER_ADMIN");
    const draft = await createProject(admin, base());
    await expect(deleteProject(admin, draft.id)).rejects.toMatchObject({ status: 403 });
    await deleteProject(owner, draft.id);
    expect(await prisma.project.findUnique({ where: { id: draft.id } })).toBeNull();
    const active = await createProject(admin, { ...base(), status: "ACTIVE" });
    await expect(deleteProject(owner, active.id)).rejects.toMatchObject({ status: 400 });
  });

  it("writes audit log entries for changes", async () => {
    expect(await prisma.auditLog.count({ where: { action: "project.created" } })).toBeGreaterThan(0);
    expect(await prisma.auditLog.count({ where: { action: "project.status_changed" } })).toBeGreaterThan(0);
    expect(await prisma.auditLog.count({ where: { action: "project.candidate_assigned" } })).toBeGreaterThan(0);
  });
});
