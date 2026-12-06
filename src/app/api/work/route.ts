import { authed, searchParamsObject } from "@/lib/api";
import { listWork } from "@/lib/services/work";

export const GET = authed(async ({ req, actor }) => listWork(actor, searchParamsObject(req)));
