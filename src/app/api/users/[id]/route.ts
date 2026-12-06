import { authed, readJson } from "@/lib/api";
import { updateUser } from "@/lib/services/users";

type P<T extends string> = { params: Promise<Record<T, string>> };

export const PATCH = authed<P<"id">>(async ({ req, actor, meta, ctx }) =>
  updateUser(actor, (await ctx.params).id, await readJson(req), meta),
);
