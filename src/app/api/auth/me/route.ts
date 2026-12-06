import { authed } from "@/lib/api";

export const GET = authed(async ({ actor }) => ({ user: actor }));
