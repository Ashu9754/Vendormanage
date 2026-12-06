/**
 * Seeds reference data (languages, work types) and the first Super Admin.
 * Idempotent: safe to run repeatedly. No demo/business records are created.
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

const LANGUAGES: [string, string][] = [
  ["English", "en"], ["Hindi", "hi"], ["Bengali", "bn"], ["Marathi", "mr"], ["Telugu", "te"], ["Tamil", "ta"],
  ["Gujarati", "gu"], ["Kannada", "kn"], ["Malayalam", "ml"], ["Punjabi", "pa"], ["Odia", "or"], ["Urdu", "ur"],
  ["Assamese", "as"],
];
const WORK_TYPES = ["Data Annotation", "Audio Transcription", "Translation", "Speech Data Collection", "Content Moderation", "Search & Ad Evaluation", "LLM Response Rating"];

async function main() {
  for (const [name, code] of LANGUAGES) await prisma.language.upsert({ where: { code }, update: {}, create: { name, code } });
  for (const name of WORK_TYPES) await prisma.workType.upsert({ where: { name }, update: {}, create: { name } });

  const email = process.env.SEED_SUPERADMIN_EMAIL?.toLowerCase();
  const password = process.env.SEED_SUPERADMIN_PASSWORD;
  if (!email || !password) throw new Error("Set SEED_SUPERADMIN_EMAIL and SEED_SUPERADMIN_PASSWORD in .env");
  const existing = await prisma.user.findUnique({ where: { email } });
  if (!existing) {
    await prisma.user.create({
      data: { email, name: "Super Admin", role: "SUPER_ADMIN", status: "ACTIVE", passwordHash: await bcrypt.hash(password, 12) },
    });
    console.log(`Created Super Admin ${email}`);
  } else console.log(`Super Admin ${email} already exists (password unchanged)`);
  console.log(`Seeded ${LANGUAGES.length} languages and ${WORK_TYPES.length} work types.`);
}

main().finally(() => prisma.$disconnect());
