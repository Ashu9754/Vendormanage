import { authed, readJson, searchParamsObject } from "@/lib/api";
import { createProject, listProjects } from "@/lib/services/projects";

export const GET = authed(async ({ req, actor }) => listProjects(actor, searchParamsObject(req)));
export const POST = authed(async ({ req, actor, meta }) =>
  Response.json(await createProject(actor, await readJson(req), meta), { status: 201 }),
);
