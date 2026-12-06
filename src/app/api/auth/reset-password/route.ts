import { open, readJson } from "@/lib/api";
import { resetPassword } from "@/lib/services/auth";

export const POST = open(async ({ req, meta }) => {
  await resetPassword(await readJson(req), meta);
  return { ok: true };
});
