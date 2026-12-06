import { open } from "@/lib/api";
import { clearSessionCookie, getSessionToken } from "@/lib/auth/session";
import { destroySession } from "@/lib/services/auth";

export const POST = open(async () => {
  await destroySession(await getSessionToken());
  await clearSessionCookie();
  return { ok: true };
});
