"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { MailResult } from "@/components/forms/created-panel";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form";
import { Icon } from "@/components/icons";
import { api, type FieldErrors } from "@/lib/client/api";
import { ROLE_LABELS } from "@/lib/rbac";
import type { Role } from "@prisma/client";

export function CreateUserButton({ roles }: { roles: Role[] }) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [v, setV] = useState({ name: "", email: "", role: roles[roles.length - 1] ?? "PROJECT_MANAGER" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<FieldErrors>({});
  const [done, setDone] = useState<{ mail: MailResult; email: string } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFe({});
    const r = await api<{ user: { id: string }; mail: MailResult }>("POST", "/api/users", v);
    setBusy(false);
    if (!r.ok) {
      setError(r.error.message);
      setFe(r.error.fieldErrors ?? {});
      return;
    }
    setDone({ mail: r.data.mail, email: v.email });
    router.refresh();
  };
  const close = () => {
    ref.current?.close();
    setDone(null);
    setV({ name: "", email: "", role: v.role });
  };

  return (
    <>
      <Button onClick={() => ref.current?.showModal()}><Icon name="plus" />Add user</Button>
      <dialog ref={ref} className="m-auto w-full max-w-md rounded-xl p-0 shadow-2xl ring-1 ring-slate-200" onClose={() => setDone(null)}>
        <div className="p-5">
          <h3 className="text-base font-semibold">Add internal user</h3>
          {done ? (
            <div className="mt-4 space-y-3">
              {done.mail.delivered ? (
                <Alert tone="success">User created. A setup email was sent to {done.email}.</Alert>
              ) : (
                <Alert tone="warning" title="User created — setup email not sent">
                  SMTP is not configured.
                  {done.mail.devLink && <code className="mt-2 block select-all break-all rounded bg-white/70 p-2 font-mono text-[11px]">{done.mail.devLink}</code>}
                </Alert>
              )}
              <div className="flex justify-end"><Button onClick={close}>Done</Button></div>
            </div>
          ) : (
            <form onSubmit={submit} className="mt-4 space-y-4" noValidate>
              {error && <Alert>{error}</Alert>}
              <Field label="Full name" required error={fe.name}><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} invalid={!!fe.name} /></Field>
              <Field label="Email" required error={fe.email}><Input type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} invalid={!!fe.email} /></Field>
              <Field label="Role" required error={fe.role}>
                <Select value={v.role} onChange={(e) => setV({ ...v, role: e.target.value as Role })}>
                  {roles.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                </Select>
              </Field>
              <p className="text-xs text-slate-500">The user will receive a link to set their own password.</p>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={close}>Cancel</Button>
                <Button type="submit" loading={busy}>Create user</Button>
              </div>
            </form>
          )}
        </div>
      </dialog>
    </>
  );
}

export function UserRowActions({ id, name, role, status, roles }: { id: string; name: string; role: Role; status: string; roles: Role[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const patch = async (body: Record<string, string>, confirmText: string) => {
    if (!window.confirm(confirmText)) return;
    setBusy(true);
    setMsg(null);
    const r = await api("PATCH", `/api/users/${id}`, body);
    setBusy(false);
    if (!r.ok) return setMsg({ tone: "error", text: r.error.message });
    router.refresh();
  };
  const resend = async () => {
    setBusy(true);
    setMsg(null);
    const r = await api<{ mail: MailResult }>("POST", `/api/users/${id}/setup-link`);
    setBusy(false);
    if (!r.ok) return setMsg({ tone: "error", text: r.error.message });
    setMsg(r.data.mail.delivered ? { tone: "info", text: "Setup email sent." } : { tone: "info", text: r.data.mail.devLink ? `SMTP not configured. Link: ${r.data.mail.devLink}` : "SMTP not configured; email not sent." });
  };
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-1.5">
        <select aria-label={`Role for ${name}`} value={role} disabled={busy} onChange={(e) => patch({ role: e.target.value }, `Change ${name}'s role to ${ROLE_LABELS[e.target.value as Role]}? They will be signed out.`)} className="h-8 rounded-[var(--radius-control)] border-0 py-0 pl-2 pr-7 text-xs ring-1 ring-inset ring-pearl/[0.12] bg-ink-950/50 text-pearl hover:ring-pearl/25 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none">
          {roles.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
        </select>
        {status === "ACTIVE" ? (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => patch({ status: "INACTIVE" }, `Deactivate ${name}? They will be signed out immediately.`)}>Deactivate</Button>
        ) : (
          <Button size="sm" variant="success" disabled={busy} onClick={() => patch({ status: "ACTIVE" }, `Activate ${name}?`)}>Activate</Button>
        )}
        <Button size="sm" variant="ghost" disabled={busy || status === "INACTIVE"} onClick={resend} title="Send password setup link">Send setup link</Button>
      </div>
      {msg && <p className={`max-w-md whitespace-normal break-all text-right text-xs ${msg.tone === "error" ? "text-red-600" : "text-slate-600"}`}>{msg.text}</p>}
    </div>
  );
}
