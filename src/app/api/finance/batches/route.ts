import { authed, readJson, searchParamsObject } from "@/lib/api";
import { createBatch, listBatches } from "@/lib/services/finance";

export const GET = authed(async ({ req, actor }) => listBatches(actor, searchParamsObject(req)));
export const POST = authed(async ({ req, actor, meta }) => Response.json(await createBatch(actor, await readJson(req), meta), { status: 201 }));
