import { authed, readJson } from "@/lib/api";
import { getPreferences, setPreferences } from "@/lib/services/notifications";

export const GET = authed(async ({ actor }) => getPreferences(actor));
export const PUT = authed(async ({ req, actor }) => setPreferences(actor, await readJson(req)));
