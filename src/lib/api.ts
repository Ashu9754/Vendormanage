import "server-only";
import { Prisma } from "@prisma/client";
import { NextResponse, type NextRequest } from "next/server";
import { AppError } from "./errors";
import { logger } from "./logger";
import { requestMeta, requireActor } from "./auth/session";
import type { Actor } from "./rbac";
import type { RequestMeta } from "./services/context";

export function errorResponse(err: unknown) {
  if (err instanceof AppError) {
    return NextResponse.json(
      { error: { code: err.code, message: err.message, fieldErrors: err.fieldErrors } },
      { status: err.status },
    );
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      const target = (err.meta?.target as string[] | undefined) ?? [];
      const field = target[0] ?? "value";
      return NextResponse.json(
        { error: { code: "CONFLICT", message: `A record with this ${field} already exists.`, fieldErrors: { [field]: ["Already in use"] } } },
        { status: 409 },
      );
    }
    if (err.code === "P2025") return NextResponse.json({ error: { code: "NOT_FOUND", message: "Record not found." } }, { status: 404 });
    if (err.code === "P2003")
      return NextResponse.json({ error: { code: "CONFLICT", message: "This record is referenced by other records and cannot be changed." } }, { status: 409 });
  }
  logger.error("unhandled API error", { error: err });
  return NextResponse.json({ error: { code: "INTERNAL", message: "Something went wrong. Please try again." } }, { status: 500 });
}

export async function readJson(req: NextRequest): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new AppError(400, "BAD_JSON", "Request body must be valid JSON.");
  }
}

export const searchParamsObject = (req: NextRequest) => Object.fromEntries(req.nextUrl.searchParams.entries());

type Handler<C> = (args: { req: NextRequest; actor: Actor; meta: RequestMeta; ctx: C }) => Promise<Response | unknown>;

/** Wraps an authenticated route handler: resolves the session, maps errors to JSON. */
export function authed<C = unknown>(handler: Handler<C>) {
  return async (req: NextRequest, ctx: C) => {
    try {
      const actor = await requireActor();
      const meta = await requestMeta();
      const out = await handler({ req, actor, meta, ctx });
      return out instanceof Response ? out : NextResponse.json(out ?? { ok: true });
    } catch (err) {
      return errorResponse(err);
    }
  };
}

/** Wraps a public route handler (no session required). */
export function open<C = unknown>(handler: (args: { req: NextRequest; meta: RequestMeta; ctx: C }) => Promise<Response | unknown>) {
  return async (req: NextRequest, ctx: C) => {
    try {
      const meta = await requestMeta();
      const out = await handler({ req, meta, ctx });
      return out instanceof Response ? out : NextResponse.json(out ?? { ok: true });
    } catch (err) {
      return errorResponse(err);
    }
  };
}
