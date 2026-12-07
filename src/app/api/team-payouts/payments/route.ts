import { authed, readJson } from "@/lib/api";
import { recordTeamPayment } from "@/lib/services/team-payouts";

/** Vendor only: { candidateId, amount, paidOn, method?, reference?, note? } */
export const POST = authed(async ({ req, actor, meta }) => recordTeamPayment(actor, await readJson(req), meta));
