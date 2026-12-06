/** Read-only: recomputes every work record's payouts and every payable's totals and reports differences. Exit code 1 on any mismatch. */
import { prisma } from "../src/lib/db";
import { verifyFinance } from "../src/lib/finance/verify";

async function main() {
  const r = await verifyFinance(prisma);
  console.log(`Checked ${r.workChecked} work record(s) and ${r.payablesChecked} payable(s).`);
  for (const n of r.notes) console.log(`note: ${n}`);
  if (r.ok) console.log("OK: stored payouts and payables match the recalculation.");
  else {
    console.table(r.issues);
    process.exitCode = 1;
  }
}
main().finally(() => prisma.$disconnect());
