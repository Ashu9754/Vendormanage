import { authed } from "@/lib/api";
import { reportResults } from "@/lib/services/reports";

type P<T extends string> = { params: Promise<Record<T, string>> };

/** ?status=ALL|FAILED|UNMAPPED|SUCCESS|UPDATED|DUPLICATE & format=csv|xlsx */
export const GET = authed<P<"id">>(async ({ req, actor, ctx }) => {
  const sp = req.nextUrl.searchParams;
  const f = await reportResults(actor, (await ctx.params).id, { status: sp.get("status") ?? undefined, format: sp.get("format") ?? undefined });
  return new Response(new Uint8Array(f.buffer), {
    headers: { "Content-Type": f.contentType, "Content-Disposition": `attachment; filename="${encodeURIComponent(f.fileName)}"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
});
