import { authed, searchParamsObject } from "@/lib/api";
import { unmappedQueue } from "@/lib/services/external-ids";

export const GET = authed(async ({ req, actor }) => unmappedQueue(actor, searchParamsObject(req)));
