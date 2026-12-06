import { authed, readJson } from "@/lib/api";
import { deleteProject, getProject, updateProject } from "@/lib/services/projects";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const GET = authed<P<"id">>(async ({ actor, ctx }) => getProject(actor, (await ctx.params).id));
export const PATCH = authed<P<"id">>(async ({ req, actor, meta, ctx }) =>
  updateProject(actor, (await ctx.params).id, await readJson(req), meta),
);
export const DELETE = authed<P<"id">>(async ({ actor, meta, ctx }) => {
  await deleteProject(actor, (await ctx.params).id, meta);
  return { ok: true };
});
