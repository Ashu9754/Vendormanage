import { z } from "zod";
import { authed, readJson } from "@/lib/api";
import { markNotificationsRead } from "@/lib/services/notifications";
import { parse } from "@/lib/validation/parse";

export const POST = authed(async ({ req, actor }) => {
  const { ids } = parse(z.object({ ids: z.array(z.string()).optional() }), await readJson(req));
  return { updated: await markNotificationsRead(actor, ids) };
});
