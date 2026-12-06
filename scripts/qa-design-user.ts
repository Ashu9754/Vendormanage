/** Local-only: creates (or resets) a QA Admin used for visual design checks. Never run against production. */
import { prisma } from "../src/lib/db";
import { hashPassword } from "../src/lib/auth/crypto";

async function main() {
  if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? "")) throw new Error("Refusing: not a local database");
  const [email, password] = process.argv.slice(2);
  const passwordHash = await hashPassword(password);
  const u = await prisma.user.upsert({
    where: { email },
    create: { email, name: "QA Design Check", role: "ADMIN", status: "ACTIVE", passwordHash },
    update: { passwordHash, status: "ACTIVE" },
  });
  console.log(`QA user ready: ${u.role} ${u.email}`);
}
main().finally(() => prisma.$disconnect());
