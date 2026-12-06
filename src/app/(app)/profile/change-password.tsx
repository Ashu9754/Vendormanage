"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form";
import { api, type FieldErrors } from "@/lib/client/api";

export function ChangePassword() {
  const [v, setV] = useState({ currentPassword: "", password: "", confirmPassword: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<FieldErrors>({});
  const [ok, setOk] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFe({});
    setOk(false);
    const r = await api("POST", "/api/auth/change-password", v);
    setBusy(false);
    if (!r.ok) {
      setError(r.error.message);
      setFe(r.error.fieldErrors ?? {});
      return;
    }
    setOk(true);
    setV({ currentPassword: "", password: "", confirmPassword: "" });
  };
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {ok && <Alert tone="success">Password changed. Other devices have been signed out.</Alert>}
      {error && <Alert>{error}</Alert>}
      <Field label="Current password" error={fe.currentPassword}><Input type="password" autoComplete="current-password" value={v.currentPassword} onChange={(e) => setV({ ...v, currentPassword: e.target.value })} invalid={!!fe.currentPassword} /></Field>
      <Field label="New password" error={fe.password} hint="Min 8 characters with a letter and a number."><Input type="password" autoComplete="new-password" value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} invalid={!!fe.password} /></Field>
      <Field label="Confirm new password" error={fe.confirmPassword}><Input type="password" autoComplete="new-password" value={v.confirmPassword} onChange={(e) => setV({ ...v, confirmPassword: e.target.value })} invalid={!!fe.confirmPassword} /></Field>
      <Button type="submit" loading={busy}>Change password</Button>
    </form>
  );
}
