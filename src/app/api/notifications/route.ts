import { authed } from "@/lib/api";
import { listNotifications } from "@/lib/services/notifications";

export const GET = authed(async ({ actor }) => listNotifications(actor));
