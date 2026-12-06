import { authed, searchParamsObject } from "@/lib/api";
import { listAuditLogs } from "@/lib/services/audit-log";

export const GET = authed(async ({ req, actor }) => listAuditLogs(actor, searchParamsObject(req)));
