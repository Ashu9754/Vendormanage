import { authed, readJson } from "@/lib/api";
import { listTemplates, saveTemplate } from "@/lib/services/reports";

export const GET = authed(async ({ actor }) => listTemplates(actor));
export const POST = authed(async ({ req, actor }) => Response.json(await saveTemplate(actor, (await readJson(req)) as Record<string, unknown>), { status: 201 }));
