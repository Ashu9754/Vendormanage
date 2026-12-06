import { authed, readJson, searchParamsObject } from "@/lib/api";
import { createRate, listRateCards } from "@/lib/services/finance";

export const GET = authed(async ({ req, actor }) => listRateCards(actor, searchParamsObject(req)));
export const POST = authed(async ({ req, actor, meta }) => Response.json(await createRate(actor, await readJson(req), meta), { status: 201 }));
