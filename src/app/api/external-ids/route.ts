import { authed, searchParamsObject } from "@/lib/api";
import { listMappings } from "@/lib/services/external-ids";

export const GET = authed(async ({ req, actor }) => listMappings(actor, searchParamsObject(req)));
