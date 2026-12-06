import { execSync } from "node:child_process";

export default function setup() {
  const url = process.env.DATABASE_URL ?? "";
  if (!url.includes("_test")) throw new Error(`Refusing to run tests against non-test database: ${url}`);
  // Apply migrations (sequences, triggers, check constraints) to the test database.
  // Non-destructive; each test file truncates tables itself via resetDb().
  execSync("npx prisma migrate deploy", { stdio: "inherit", env: process.env });
}
