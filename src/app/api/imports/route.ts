import { authed, searchParamsObject } from "@/lib/api";
import { BadRequest } from "@/lib/errors";
import { MAX_FILE_BYTES } from "@/lib/imports/parse-file";
import { createImport, listImports } from "@/lib/services/imports";

export const GET = authed(async ({ req, actor }) => listImports(actor, searchParamsObject(req)));

/** multipart/form-data: file (csv/xls/xlsx), mode? (CREATE|UPSERT), projectId? (default project) */
export const POST = authed(async ({ req, actor, meta }) => {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw BadRequest("Send the file as multipart/form-data.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) throw BadRequest("Choose a file to upload.", { file: ["A file is required"] });
  if (file.size > MAX_FILE_BYTES) throw BadRequest(`The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  const mode = form.get("mode") === "UPSERT" ? "UPSERT" : "CREATE";
  const projectId = (form.get("projectId") as string | null) || null;
  const result = await createImport(actor, { name: file.name, buffer: Buffer.from(await file.arrayBuffer()) }, { mode, projectId }, meta);
  return Response.json(result, { status: 201 });
});
