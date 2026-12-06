import { authed } from "@/lib/api";
import { assertCan } from "@/lib/services/context";
import { importTemplate } from "@/lib/services/imports";

export const GET = authed(async ({ req, actor }) => {
  assertCan(actor, "assignment:import");
  const format = req.nextUrl.searchParams.get("format") === "xlsx" ? "xlsx" : "csv";
  const buf = await importTemplate(format);
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="tsb-bulk-assignment-template.${format}"`,
      "Cache-Control": "no-store",
    },
  });
});
