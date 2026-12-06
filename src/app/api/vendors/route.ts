import { authed, readJson, searchParamsObject } from "@/lib/api";
import { createVendor, listVendors } from "@/lib/services/vendors";

export const GET = authed(async ({ req, actor }) => listVendors(actor, searchParamsObject(req)));
export const POST = authed(async ({ req, actor, meta }) =>
  Response.json(await createVendor(actor, await readJson(req), meta), { status: 201 }),
);
