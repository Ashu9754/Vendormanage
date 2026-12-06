import { authed, searchParamsObject } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { globalSearch } from "@/lib/services/search";

export const GET = authed(async ({ req, actor }) => {
  await rateLimit(`search:${actor.id}`, 120, 60_000);
  return globalSearch(actor, searchParamsObject(req));
});
