import { open } from "@/lib/api";
import { prisma } from "@/lib/db";
import { vendorOptions } from "@/lib/services/vendors";

// Public: data needed by the self-registration forms. Only non-sensitive fields.
export const GET = open(async () => ({
  languages: await prisma.language.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  vendors: await vendorOptions(),
}));
