import { authed } from "@/lib/api";
import { resendSetupLink } from "@/lib/services/users";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const POST = authed<P<"id">>(async ({ actor, ctx }) => ({ mail: await resendSetupLink(actor, (await ctx.params).id) }));
