import { authed } from "@/lib/api";
import { resumeReport } from "@/lib/services/reports";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const POST = authed<P<"id">>(async ({ actor, ctx }) => resumeReport(actor, (await ctx.params).id));
