import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getActorByToken, SESSION_TTL_MS } from "../services/auth";
import type { RequestMeta } from "../services/context";
import { Unauthorized } from "../errors";
import type { Actor } from "../rbac";

export const SESSION_COOKIE = "tsb_session";

export async function setSessionCookie(token: string) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function getSessionToken() {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

/** Current actor, memoised per request. */
export const getCurrentActor = cache(async (): Promise<Actor | null> => getActorByToken(await getSessionToken()));

export async function requireActor(): Promise<Actor> {
  const a = await getCurrentActor();
  if (!a) throw Unauthorized();
  return a;
}

/** For server components/layouts: redirect to /login instead of throwing. */
export async function requirePageActor(): Promise<Actor> {
  const a = await getCurrentActor();
  if (!a) redirect("/login");
  return a;
}

export async function requestMeta(): Promise<RequestMeta> {
  const h = await headers();
  return {
    ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? null,
    userAgent: h.get("user-agent"),
  };
}
