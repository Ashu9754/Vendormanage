import { authed, readJson, searchParamsObject } from "@/lib/api";
import { createCandidate, listCandidates } from "@/lib/services/candidates";

export const GET = authed(async ({ req, actor }) => listCandidates(actor, searchParamsObject(req)));
export const POST = authed(async ({ req, actor, meta }) =>
  Response.json(await createCandidate(actor, await readJson(req), meta), { status: 201 }),
);
