import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { nextCode } from "@/lib/ids";
import type { Actor } from "@/lib/rbac";
import { changeCandidateStatus, createCandidate, updateCandidate } from "@/lib/services/candidates";
import { dashboardStats } from "@/lib/services/dashboard";
import { generatePayables } from "@/lib/services/finance";
import { assignCandidate, assignVendor, createProject } from "@/lib/services/projects";
import { myTeamEarnings, recordTeamPayment, setTeamRate, vendorTeamPayouts, voidTeamPayment } from "@/lib/services/team-payouts";
import { createVendor } from "@/lib/services/vendors";
import { getWorkRecord, qcAction } from "@/lib/services/work";
import { actorFor, candidateInput, makeUser, resetDb, seedRefs, vendorInput } from "../helpers";

const today = new Date().toISOString().slice(0, 10);

/** The candidate's earnings view, which must be the vendor-paid one. */
async function earnings(a: Actor) {
  const r = await myTeamEarnings(a);
  if (!r.vendor) throw new Error("expected a vendor-paid candidate");
  return r;
}

describe("vendor team payouts: the vendor alone sets and pays its team (database)", () => {
  let admin: Actor, owner: Actor, finance: Actor, vendorA: Actor, vendorB: Actor, member: Actor;
  let memberId = "", otherTeamId = "", assignmentId = "", workId = "", projectId = "", vendorAId = "";

  beforeAll(async () => {
    await resetDb();
    const refs = await seedRefs();
    admin = await makeUser("ADMIN");
    owner = await makeUser("SUPER_ADMIN");
    finance = await makeUser("FINANCE");
    const p = await createProject(owner, {
      name: "Team pay project", clientId: refs.client.id, platformId: refs.platform.id, category: "Speech",
      languageIds: [refs.hi.id], workTypeIds: [refs.wt.id], managerIds: [admin.id],
      candidateRate: 500, vendorRate: 100, clientBillingRate: 900, status: "ACTIVE",
    });
    projectId = p.id;
    const va = await createVendor(admin, vendorInput());
    const vb = await createVendor(admin, vendorInput());
    vendorAId = va.vendor.id;
    vendorA = await actorFor((await prisma.vendor.findUniqueOrThrow({ where: { id: va.vendor.id } })).userId!);
    vendorB = await actorFor((await prisma.vendor.findUniqueOrThrow({ where: { id: vb.vendor.id } })).userId!);
    // The vendor adds its own team member (active at once).
    const m = await createCandidate(vendorA, candidateInput(refs.hi.id));
    memberId = m.candidate.id;
    member = await actorFor((await prisma.candidate.findUniqueOrThrow({ where: { id: memberId } })).userId!);
    otherTeamId = (await createCandidate(vendorB, candidateInput(refs.hi.id))).candidate.id;
    await assignVendor(admin, projectId, { vendorId: va.vendor.id });
    const a = await assignCandidate(admin, projectId, { candidateId: memberId, languageId: refs.hi.id, workTypeId: refs.wt.id, externalCandidateId: "HIN-T1" });
    assignmentId = a.id;
    const w = await prisma.workRecord.create({
      data: {
        code: await nextCode(prisma, "work"), assignmentId, projectId, candidateId: memberId, vendorId: va.vendor.id, languageId: refs.hi.id, workTypeId: refs.wt.id,
        workDate: new Date(`${today}T00:00:00Z`), unit: "HOURS", submittedQty: 5, approvedQty: 5, status: "APPROVED",
      },
    });
    workId = w.id;
    await qcAction(admin, workId, { action: "final_approve", quantity: "5" });
  }, 120_000);

  it("TSB pays the vendor only: no TSB payout or payable for the vendor's candidate", async () => {
    expect(await prisma.payoutLine.count({ where: { workRecordId: workId, recipientType: "CANDIDATE", status: { in: ["CALCULATED", "INCLUDED"] } } })).toBe(0);
    const v = await prisma.payoutLine.findFirstOrThrow({ where: { workRecordId: workId, recipientType: "VENDOR", status: "CALCULATED" } });
    expect(v.amount.toString()).toBe("500"); // 5 h × vendor rate 100
    await generatePayables(finance, { projectId });
    expect(await prisma.payable.count({ where: { candidateId: memberId } })).toBe(0);
    expect((await prisma.payable.findFirstOrThrow({ where: { vendorId: vendorAId } })).grossAmount.toString()).toBe("500");
    // No team rate yet → nothing earned from the vendor either.
    expect((await prisma.workRecord.findUniqueOrThrow({ where: { id: workId } })).teamPayout.toString()).toBe("0");
  });

  it("the vendor sets the team rate; earnings follow final-approved work", async () => {
    const r = await setTeamRate(vendorA, assignmentId, { teamRate: "300" });
    expect(r.recalculated).toBe(1);
    expect((await prisma.workRecord.findUniqueOrThrow({ where: { id: workId } })).teamPayout.toString()).toBe("1500");
    const d = await vendorTeamPayouts(vendorA);
    expect(d.team.find((t) => t.id === memberId)).toMatchObject({ earned: "1500.00", paid: "0.00", pending: "1500.00", ratesMissing: false });
    expect(d.assignments.find((a) => a.id === assignmentId)?.teamRate).toBe("300.00");
  });

  it("TSB has no hand in it: Super Admin, Admin and Finance can neither read nor change team pay", async () => {
    for (const staff of [owner, admin, finance]) {
      await expect(setTeamRate(staff, assignmentId, { teamRate: "1" })).rejects.toMatchObject({ status: 403 });
      await expect(vendorTeamPayouts(staff)).rejects.toMatchObject({ status: 403 });
      await expect(recordTeamPayment(staff, { candidateId: memberId, amount: "1", paidOn: today })).rejects.toMatchObject({ status: 403 });
      await expect(myTeamEarnings(staff)).rejects.toMatchObject({ status: 403 });
      // TSB's work view does not reveal the vendor's team payout.
      expect((await getWorkRecord(staff, workId)).candidatePayout).toBeNull();
    }
    // Another vendor cannot touch this team.
    await expect(setTeamRate(vendorB, assignmentId, { teamRate: "1" })).rejects.toMatchObject({ status: 404 });
    expect((await vendorTeamPayouts(vendorB)).team.map((t) => t.id)).toEqual([otherTeamId]);
  });

  it("the vendor records and voids payments; the candidate sees rate, earnings and payments", async () => {
    await expect(recordTeamPayment(vendorA, { candidateId: otherTeamId, amount: "100", paidOn: today })).rejects.toMatchObject({ status: 400 });
    await expect(recordTeamPayment(vendorA, { candidateId: memberId, amount: "0", paidOn: today })).rejects.toMatchObject({ status: 400 });
    const pay = await recordTeamPayment(vendorA, { candidateId: memberId, amount: "1000", paidOn: today, method: "UPI", reference: "UPI-123" });
    expect(await prisma.notification.count({ where: { userId: member.id, link: "/earnings" } })).toBe(1);
    let mine = await earnings(member);
    expect(mine.totals).toMatchObject({ earned: "1500.00", paid: "1000.00", pending: "500.00" });
    expect(mine.assignments[0].teamRate).toBe("300.00");
    expect(mine.payments.map((p) => p.reference)).toEqual(["UPI-123"]);
    expect((await getWorkRecord(member, workId)).candidatePayout).toBe("1500");
    expect((await getWorkRecord(vendorA, workId)).candidatePayout).toBe("1500");
    const cd = await dashboardStats(member);
    if (cd.kind !== "candidate" || !("money" in cd)) throw new Error("candidate dashboard missing");
    expect(cd.paidBy).toBeTruthy();
    expect(cd.money).toMatchObject({ earned: "1500.00", paid: "1000.00" });

    await expect(voidTeamPayment(vendorB, pay.id, { reason: "not mine" })).rejects.toMatchObject({ status: 404 });
    await voidTeamPayment(vendorA, pay.id, { reason: "Entered twice" });
    await expect(voidTeamPayment(vendorA, pay.id, { reason: "again" })).rejects.toMatchObject({ status: 400 });
    mine = await earnings(member);
    expect(mine.totals).toMatchObject({ paid: "0.00", pending: "1500.00" });
    expect(mine.payments).toHaveLength(0);
  });

  it("the vendor manages its team: edits profiles and deactivates/reactivates, but cannot move members or lift TSB restrictions", async () => {
    await updateCandidate(vendorA, memberId, { city: "Nagpur", vendorId: null });
    const c = await prisma.candidate.findUniqueOrThrow({ where: { id: memberId } });
    expect(c.city).toBe("Nagpur");
    expect(c.vendorId).toBe(vendorAId); // vendorId is ignored for vendors
    await expect(updateCandidate(vendorB, memberId, { city: "X" })).rejects.toMatchObject({ status: 404 });
    await changeCandidateStatus(vendorA, memberId, { action: "deactivate", reason: "On leave" });
    expect((await prisma.candidate.findUniqueOrThrow({ where: { id: memberId } })).status).toBe("INACTIVE");
    await changeCandidateStatus(vendorA, memberId, { action: "activate" });
    expect((await prisma.candidate.findUniqueOrThrow({ where: { id: memberId } })).status).toBe("ACTIVE");
    await expect(changeCandidateStatus(vendorA, memberId, { action: "restrict", reason: "x" })).rejects.toMatchObject({ status: 400 });
    await expect(changeCandidateStatus(vendorB, memberId, { action: "deactivate", reason: "x" })).rejects.toMatchObject({ status: 403 });
  });
});
