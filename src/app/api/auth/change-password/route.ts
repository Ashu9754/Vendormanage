import { authed, readJson } from "@/lib/api";
import { getSessionToken } from "@/lib/auth/session";
import { changePassword } from "@/lib/services/auth";

export const POST = authed(async ({ req, actor }) => {
  await changePassword(actor, await readJson(req), await getSessionToken());
  return { ok: true };
});
