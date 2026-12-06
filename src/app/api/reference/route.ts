import { authed, readJson } from "@/lib/api";
import { createReference, referenceDataFor } from "@/lib/services/reference";

export const GET = authed(async ({ actor }) => referenceDataFor(actor));
export const POST = authed(async ({ req, actor, meta }) =>
  Response.json(await createReference(actor, await readJson(req), meta), { status: 201 }),
);
