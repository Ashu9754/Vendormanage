import { authed, readJson } from "@/lib/api";
import { generatePayables } from "@/lib/services/finance";

export const POST = authed(async ({ req, actor, meta }) => generatePayables(actor, await readJson(req), meta));
