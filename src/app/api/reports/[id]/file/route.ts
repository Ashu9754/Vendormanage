import { authed } from "@/lib/api";
import { originalFile } from "@/lib/services/reports";

type P<T extends string> = { params: Promise<Record<T, string>> };

/** The original uploaded file, byte-for-byte. Always served as a download. */
export const GET = authed<P<"id">>(async ({ actor, ctx }) => {
  const o = await originalFile(actor, (await ctx.params).id);
  const f = { buffer: o.buffer, fileName: o.fileName, contentType: o.mimeType };
  return new Response(new Uint8Array(f.buffer), {
    headers: { "Content-Type": f.contentType, "Content-Disposition": `attachment; filename="${encodeURIComponent(f.fileName)}"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
});
