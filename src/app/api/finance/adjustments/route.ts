import { authed, readJson, searchParamsObject } from "@/lib/api";
import { createAdjustment, listAdjustments } from "@/lib/services/finance";

export const GET = authed(async ({ req, actor }) => listAdjustments(actor, searchParamsObject(req)));
export const POST = authed(async ({ req, actor, meta }) => Response.json(await createAdjustment(actor, await readJson(req), meta), { status: 201 }));
