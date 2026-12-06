import { authed, readJson } from "@/lib/api";
import { changeProjectStatus } from "@/lib/services/projects";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const POST = authed<P<"id">>(async ({ req, actor, meta, ctx }) =>
  changeProjectStatus(actor, (await ctx.params).id, await readJson(req), meta),
);
