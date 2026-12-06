import { authed, readJson, searchParamsObject } from "@/lib/api";
import { createUser, listUsers } from "@/lib/services/users";

export const GET = authed(async ({ req, actor }) => listUsers(actor, searchParamsObject(req)));
export const POST = authed(async ({ req, actor, meta }) =>
  Response.json(await createUser(actor, await readJson(req), meta), { status: 201 }),
);
