/** Recalculates payout lines for every project's work records (idempotent). Run after deploying the finance module or bulk rate changes. */
import { prisma } from "../src/lib/db";
import { recalculateProjectPayouts } from "../src/lib/services/work";

async function main() {
  const projects = await prisma.project.findMany({ select: { id: true, code: true } });
  for (const p of projects) console.log(`${p.code}: ${await recalculateProjectPayouts(p.id, null, "Finance backfill")} work record(s) recalculated`);
  const lines = await prisma.payoutLine.groupBy({ by: ["recipientType", "status"], _count: { _all: true }, _sum: { amount: true } });
  console.table(lines.map((l) => ({ recipient: l.recipientType, status: l.status, lines: l._count._all, amount: l._sum.amount?.toString() })));
}
main().finally(() => prisma.$disconnect());
