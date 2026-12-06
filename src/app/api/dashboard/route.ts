import { authed } from "@/lib/api";
import { dashboardStats } from "@/lib/services/dashboard";

export const GET = authed(async ({ actor }) => dashboardStats(actor));
