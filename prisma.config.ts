// Prisma CLI configuration (replaces the deprecated package.json "prisma" key).
// With a config file Prisma no longer loads .env by itself, so load it here;
// variables already set (CI, Docker, `dotenv -e .env.test`) take precedence.
import "dotenv/config";
import path from "node:path";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: path.join("prisma", "schema.prisma"),
  migrations: {
    path: path.join("prisma", "migrations"),
    seed: "tsx prisma/seed.ts",
  },
});
