import { open, readJson } from "@/lib/api";
import { setSessionCookie } from "@/lib/auth/session";
import { login } from "@/lib/services/auth";

export const POST = open(async ({ req, meta }) => {
  const { token, user } = await login(await readJson(req), meta);
  await setSessionCookie(token);
  return { user };
});
