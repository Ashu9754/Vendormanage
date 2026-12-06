import "server-only";
import { prisma } from "@/lib/db";
import { managerOptions } from "@/lib/services/users";

export async function projectFormOptions() {
  const [clients, platforms, languages, workTypes, managers] = await Promise.all([
    prisma.client.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.platform.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.language.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.workType.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    managerOptions(),
  ]);
  return { clients, platforms, languages, workTypes, managers: managers.map((m) => ({ id: m.id, name: `${m.name}${m.role === "PROJECT_MANAGER" ? "" : " (Admin)"}` })) };
}
