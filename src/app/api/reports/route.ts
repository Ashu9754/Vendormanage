import { authed, searchParamsObject } from "@/lib/api";
import { BadRequest } from "@/lib/errors";
import { MAX_FILE_BYTES } from "@/lib/imports/parse-file";
import { createReport, listReports } from "@/lib/services/reports";

export const GET = authed(async ({ req, actor }) => listReports(actor, searchParamsObject(req)));

/** multipart/form-data: file OR googleSheetUrl, reportType, projectId?, periodStart?, periodEnd?, title?, supersedesId?, templateId?, defaultUnit? */
export const POST = authed(async ({ req, actor, meta }) => {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw BadRequest("Send the report as multipart/form-data.");
  }
  const f = form.get("file");
  let file: { name: string; buffer: Buffer } | null = null;
  if (f instanceof File && f.size > 0) {
    if (f.size > MAX_FILE_BYTES) throw BadRequest("The file is larger than 10 MB.");
    file = { name: f.name, buffer: Buffer.from(await f.arrayBuffer()) };
  }
  const opts: Record<string, string | null> = {};
  for (const k of ["reportType", "projectId", "periodStart", "periodEnd", "title", "supersedesId", "templateId", "defaultUnit", "googleSheetUrl"]) {
    const v = form.get(k);
    opts[k] = typeof v === "string" && v.trim() ? v.trim() : null;
  }
  if (!opts.defaultUnit) delete opts.defaultUnit;
  return Response.json(await createReport(actor, file, opts, meta), { status: 201 });
});
