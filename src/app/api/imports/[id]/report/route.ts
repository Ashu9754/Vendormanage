import { authed } from "@/lib/api";
import { importReport } from "@/lib/services/imports";

type P<T extends string> = { params: Promise<Record<T, string>> };

/** ?status=FAILED (default) | ALL | SUCCESS | DUPLICATE | UPDATED & format=csv|xlsx */
export const GET = authed<P<"id">>(async ({ req, actor, ctx }) => {
  const sp = req.nextUrl.searchParams;
  const { buffer, fileName, contentType } = await importReport(actor, (await ctx.params).id, { status: sp.get("status") ?? undefined, format: sp.get("format") ?? undefined });
  return new Response(new Uint8Array(buffer), {
    headers: { "Content-Type": contentType, "Content-Disposition": `attachment; filename="${fileName}"`, "Cache-Control": "no-store" },
  });
});
