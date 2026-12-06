import { open, readJson } from "@/lib/api";
import { setSessionCookie } from "@/lib/auth/session";
import { registerCandidate } from "@/lib/services/auth";

export const POST = open(async ({ req, meta }) => {
  const { token, code } = await registerCandidate(await readJson(req), meta);
  await setSessionCookie(token);
  return Response.json({ code }, { status: 201 });
});
