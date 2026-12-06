import { authed } from "@/lib/api";
import { financeDashboard } from "@/lib/services/finance";

export const GET = authed(async ({ actor }) => financeDashboard(actor));
