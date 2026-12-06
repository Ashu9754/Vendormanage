import { authed, searchParamsObject } from "@/lib/api";
import { listPayables } from "@/lib/services/finance";

export const GET = authed(async ({ req, actor }) => listPayables(actor, searchParamsObject(req)));
