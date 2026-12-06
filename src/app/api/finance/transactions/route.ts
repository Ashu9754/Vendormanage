import { authed, searchParamsObject } from "@/lib/api";
import { listTransactions } from "@/lib/services/finance";

export const GET = authed(async ({ req, actor }) => listTransactions(actor, searchParamsObject(req)));
