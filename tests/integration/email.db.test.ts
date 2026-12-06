/**
 * Real SMTP delivery through the notification outbox, against a local Mailpit
 * (docker run -p 1026:1025 -p 8026:8025 axllent/mailpit). Skipped when
 * TEST_SMTP_HOST / TEST_MAILPIT_API are not set.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { dispatchPendingEmails, notifyUsers } from "@/lib/notify";
import { makeUser, resetDb } from "../helpers";

const api = process.env.TEST_MAILPIT_API;
const run = !!(process.env.TEST_SMTP_HOST && api);

interface MailpitList { messages: { ID: string; Subject: string; To: { Address: string }[] }[] }
const inbox = async (to: string) => {
  const r = (await (await fetch(`${api}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json()) as MailpitList;
  return r.messages;
};

describe.skipIf(!run)("notification email delivery (SMTP, database)", () => {
  const saved = { host: process.env.SMTP_HOST, port: process.env.SMTP_PORT, from: process.env.SMTP_FROM };

  beforeAll(async () => {
    await resetDb();
    process.env.SMTP_HOST = process.env.TEST_SMTP_HOST;
    process.env.SMTP_PORT = process.env.TEST_SMTP_PORT;
    process.env.SMTP_FROM = "TSB Portal <no-reply@tsb.test>";
  });
  afterAll(() => {
    process.env.SMTP_HOST = saved.host;
    process.env.SMTP_PORT = saved.port;
    process.env.SMTP_FROM = saved.from;
  });

  it("sends queued emails once, records SENT, and honours the user's email preference", async () => {
    const on = await makeUser("ADMIN");
    const off = await makeUser("ADMIN");
    await prisma.notificationPreference.create({ data: { userId: off.id, event: "import.partial_failure", inApp: true, email: false } });

    await notifyUsers(prisma, [on.id, off.id], { type: "import.partial_failure", title: "IMP-09999 finished with 2 failed rows", body: "Open the import to fix them.", link: "/projects/bulk" });
    const rows = await prisma.notification.findMany({ where: { userId: { in: [on.id, off.id] } } });
    expect(rows.find((r) => r.userId === on.id)!.emailStatus).toBe("PENDING");
    expect(rows.find((r) => r.userId === off.id)!.emailStatus).toBe("SKIPPED");

    // Two dispatchers at once (two workers): the email still goes out exactly once.
    const [a, b] = await Promise.all([dispatchPendingEmails(), dispatchPendingEmails()]);
    expect(a.sent + b.sent).toBe(1);

    const sent = await prisma.notification.findFirstOrThrow({ where: { userId: on.id } });
    expect(sent.emailStatus).toBe("SENT");
    expect(sent.emailedAt).toBeTruthy();
    expect(sent.emailClaimedAt).toBeTruthy();

    let msgs: Awaited<ReturnType<typeof inbox>> = [];
    for (let i = 0; i < 20 && !msgs.length; i++) {
      msgs = await inbox(on.email);
      if (!msgs.length) await new Promise((r) => setTimeout(r, 150));
    }
    expect(msgs).toHaveLength(1);
    expect(msgs[0].Subject).toBe("[TSB Portal] IMP-09999 finished with 2 failed rows");
    expect(await inbox(off.email)).toHaveLength(0);
  });

  it("retries a failed send and gives up after three attempts", async () => {
    const u = await makeUser("ADMIN");
    process.env.SMTP_PORT = "1"; // nothing listens here
    await notifyUsers(prisma, [u.id], { type: "import.partial_failure", title: "Will not send" });
    for (let i = 0; i < 3; i++) await dispatchPendingEmails();
    const n = await prisma.notification.findFirstOrThrow({ where: { userId: u.id } });
    expect(n).toMatchObject({ emailStatus: "FAILED", emailAttempts: 3 });
    expect(n.emailError).toBeTruthy();
    process.env.SMTP_PORT = process.env.TEST_SMTP_PORT;
  });

  it("recovers a stuck send only after its claim is 10 minutes old", async () => {
    const u = await makeUser("ADMIN");
    const fresh = await prisma.notification.create({ data: { userId: u.id, type: "x", title: "old, claimed just now", emailStatus: "SENDING", emailClaimedAt: new Date(), createdAt: new Date(Date.now() - 3600_000) } });
    const stale = await prisma.notification.create({ data: { userId: u.id, type: "x", title: "claimed long ago", emailStatus: "SENDING", emailClaimedAt: new Date(Date.now() - 11 * 60_000) } });
    await dispatchPendingEmails(0);
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: fresh.id } })).emailStatus).toBe("SENDING");
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: stale.id } })).emailStatus).toBe("PENDING");
  });
});
