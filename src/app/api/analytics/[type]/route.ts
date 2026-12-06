import { authed, searchParamsObject } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { buildCatalogReport, exportCatalogReport } from "@/lib/reports/catalog";

type P<T extends string> = { params: Promise<Record<T, string>> };

/** ?format=json|csv|xlsx|pdf & projectId, vendorId, languageId, workTypeId, from, to (+ batchId for batch statements) */
export const GET = authed<P<"type">>(async ({ req, actor, ctx }) => {
  const { type } = await ctx.params;
  const sp = searchParamsObject(req);
  if (!sp.format || sp.format === "json") return buildCatalogReport(actor, type, sp);
  await rateLimit(`export:${actor.id}`, 30, 60_000); // exports are heavy
  const f = await exportCatalogReport(actor, type, sp.format, sp);
  return new Response(new Uint8Array(f.buffer), { headers: { "Content-Type": f.contentType, "Content-Disposition": `attachment; filename="${f.fileName}"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
});
