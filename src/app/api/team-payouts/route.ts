import { authed } from "@/lib/api";
import { vendorTeamPayouts } from "@/lib/services/team-payouts";

/** Vendor only: team ledger, assignment team rates and payments made. */
export const GET = authed(async ({ actor }) => vendorTeamPayouts(actor));
