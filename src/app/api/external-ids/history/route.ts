import { authed, searchParamsObject } from "@/lib/api";
import { mappingHistory } from "@/lib/services/external-ids";

export const GET = authed(async ({ req, actor }) => mappingHistory(actor, searchParamsObject(req)));
