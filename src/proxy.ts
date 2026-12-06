import { NextResponse, type NextRequest } from "next/server";

/**
 * CSRF defence in depth (the session cookie is already SameSite=Lax):
 * state-changing API requests must come from this origin. Browsers always send
 * Origin on cross-origin POST/PUT/PATCH/DELETE, and Sec-Fetch-Site on modern
 * engines; a request from another site is rejected before any handler runs.
 */
const UNSAFE = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function proxy(req: NextRequest) {
  if (!UNSAFE.has(req.method)) return NextResponse.next();
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return reject();
  const origin = req.headers.get("origin");
  if (origin) {
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    let originHost: string | null = null;
    try {
      originHost = new URL(origin).host;
    } catch {
      return reject();
    }
    const allowed = new Set([host, ...(process.env.APP_URL ? [new URL(process.env.APP_URL).host] : [])]);
    if (!allowed.has(originHost)) return reject();
  }
  return NextResponse.next();
}

function reject() {
  return NextResponse.json({ error: { code: "FORBIDDEN", message: "Cross-site request blocked." } }, { status: 403 });
}

export const config = { matcher: ["/api/:path*"] };
