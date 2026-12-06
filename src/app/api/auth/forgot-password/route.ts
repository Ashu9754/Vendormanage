import { open, readJson } from "@/lib/api";
import { requestPasswordReset } from "@/lib/services/auth";

export const POST = open(async ({ req, meta }) => requestPasswordReset(await readJson(req), meta));
