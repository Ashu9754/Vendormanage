import { authed, searchParamsObject } from "@/lib/api";
import { workSummary, type SummaryGroup } from "@/lib/services/work";

const GROUPS: SummaryGroup[] = ["project", "candidate", "vendor", "language", "workType", "status"];

export const GET = authed(async ({ req, actor }) => {
  const sp = searchParamsObject(req);
  const group = GROUPS.includes(sp.group as SummaryGroup) ? (sp.group as SummaryGroup) : "project";
  return workSummary(actor, sp, group);
});
