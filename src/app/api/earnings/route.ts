import { authed } from "@/lib/api";
import { myTeamEarnings } from "@/lib/services/team-payouts";

/** Vendor candidates: the rate, earnings and payments their vendor recorded. */
export const GET = authed(async ({ actor }) => myTeamEarnings(actor));
