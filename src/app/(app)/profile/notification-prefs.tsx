"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { api } from "@/lib/client/api";

type Pref = { event: string; label: string; description: string; inApp: boolean; email: boolean };

export function NotificationPrefs() {
  const [prefs, setPrefs] = useState<Pref[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    api<Pref[]>("GET", "/api/notifications/preferences").then((r) => (r.ok ? setPrefs(r.data) : setMsg({ ok: false, text: r.error.message })));
  }, []);
  if (!prefs) return <p className="text-sm text-slate-500">{msg?.text ?? "Loading…"}</p>;
  const toggle = (event: string, k: "inApp" | "email") => setPrefs(prefs.map((p) => (p.event === event ? { ...p, [k]: !p[k] } : p)));
  const save = async () => {
    setBusy(true);
    const r = await api<Pref[]>("PUT", "/api/notifications/preferences", { preferences: prefs.map(({ event, inApp, email }) => ({ event, inApp, email })) });
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: r.error.message });
    setPrefs(r.data);
    setMsg({ ok: true, text: "Notification preferences saved." });
  };
  return (
    <div>
      <table className="min-w-full text-sm">
        <thead><tr className="text-left text-xs font-medium text-slate-500"><th className="py-2">Event</th><th className="w-20 py-2 text-center">In-app</th><th className="w-20 py-2 text-center">Email</th></tr></thead>
        <tbody className="divide-y divide-slate-100">
          {prefs.map((p) => (
            <tr key={p.event}>
              <td className="py-2 pr-4"><div className="font-medium text-slate-800">{p.label}</div><div className="text-xs text-slate-500">{p.description}</div></td>
              <td className="text-center"><input type="checkbox" aria-label={`${p.label} in-app`} checked={p.inApp} onChange={() => toggle(p.event, "inApp")} /></td>
              <td className="text-center"><input type="checkbox" aria-label={`${p.label} email`} checked={p.email} onChange={() => toggle(p.event, "email")} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-slate-500">You only receive notifications about records you are allowed to see. Emails require the server&apos;s SMTP settings.</p>
      {msg && <div className="mt-3"><Alert tone={msg.ok ? "success" : "error"}>{msg.text}</Alert></div>}
      <div className="mt-3 flex justify-end"><Button onClick={save} loading={busy}>Save preferences</Button></div>
    </div>
  );
}
