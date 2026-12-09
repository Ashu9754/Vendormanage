"use client";
import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { Icon } from "../icons";

/**
 * Shared look of text/select/date controls, without width or vertical padding. Use it when a
 * control needs its own size: adding `w-auto` or `py-0` to `control` does not work, because two
 * utilities for the same property are resolved by Tailwind's stylesheet order, not class order.
 */
export const controlLook =
  "rounded-[var(--radius-control)] border-0 bg-ink-950/50 px-3 text-sm text-pearl shadow-xs ring-1 ring-inset ring-pearl/[0.12] placeholder:text-slate-400 hover:ring-pearl/25 focus:bg-ink-950/70 focus:ring-2 focus:ring-inset focus:ring-coral focus:outline-none disabled:bg-pearl/[0.03] disabled:text-slate-500";
/** Full-width form control (text inputs, selects, textareas in forms). */
export const control = `block w-full py-2 ${controlLook}`;
const invalid = "ring-red-400 focus:ring-red-500";

export function Field({ label, error, hint, required, children, className = "", labelClassName = "mb-1.5 text-[13px] font-medium text-slate-700" }: { label: string; error?: string[] | string; hint?: string; required?: boolean; children: ReactNode; className?: string; labelClassName?: string }) {
  const msg = Array.isArray(error) ? error[0] : error;
  return (
    <label className={`block ${className}`}>
      <span className={`block ${labelClassName}`}>
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </span>
      {children}
      {msg ? <span className="mt-1 block text-xs text-red-600">{msg}</span> : hint ? <span className="mt-1 block text-xs text-slate-500">{hint}</span> : null}
    </label>
  );
}

/** A leading icon inside a control (e.g. a mail icon in an email field). */
function Lead({ icon }: { icon?: string }) {
  return icon ? <Icon name={icon} className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-slate-400" /> : null;
}

export function Input({ invalid: bad, className = "", icon, ...rest }: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean; icon?: string }) {
  if (!icon) return <input className={`${control} ${bad ? invalid : ""} ${className}`} {...rest} />;
  return (
    <span className="relative block">
      <Lead icon={icon} />
      <input className={`${control} pl-11 ${bad ? invalid : ""} ${className}`} {...rest} />
    </span>
  );
}

/** Password field with a show/hide toggle, so people can check what they typed (no paste-only flows). */
export function PasswordInput({ invalid: bad, className = "", icon, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { invalid?: boolean; icon?: string }) {
  const [shown, setShown] = useState(false);
  return (
    <span className="relative block">
      <Lead icon={icon} />
      <input type={shown ? "text" : "password"} className={`${control} pr-10 ${icon ? "pl-11" : ""} ${bad ? invalid : ""} ${className}`} spellCheck={false} autoCapitalize="none" {...rest} />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-label={shown ? "Hide password" : "Show password"}
        aria-pressed={shown}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-[var(--radius-control)] text-slate-400 hover:text-pearl focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-coral"
      >
        <Icon name={shown ? "eyeOff" : "eye"} className={icon ? "size-5" : "size-4"} />
      </button>
    </span>
  );
}

export function Textarea({ invalid: bad, className = "", ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }) {
  return <textarea className={`${control} ${bad ? invalid : ""} ${className}`} rows={4} {...rest} />;
}

export function Select({ invalid: bad, className = "", children, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }) {
  return (
    <select className={`${control} pr-8 ${bad ? invalid : ""} ${className}`} {...rest}>
      {children}
    </select>
  );
}

/** Multi-select rendered as toggle chips (works well for ≤ ~30 options). */
export function ChipSelect({ options, value, onChange, invalid: bad }: { options: { id: string; name: string }[]; value: string[]; onChange: (v: string[]) => void; invalid?: boolean }) {
  return (
    <div className={`flex flex-wrap gap-1.5 rounded-md p-2 ring-1 ring-inset ${bad ? "ring-red-400" : "ring-slate-300"} bg-white`}>
      {options.length === 0 && <span className="px-1 text-xs text-slate-400">No options available</span>}
      {options.map((o) => {
        const on = value.includes(o.id);
        return (
          <button
            type="button"
            key={o.id}
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== o.id) : [...value, o.id])}
            className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${on ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}
          >
            {o.name}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Multi-select dropdown with search: the closed control lists the chosen names, the open panel
 * shows a checkbox list. Use it instead of ChipSelect when the option list is long.
 */
export function MultiSelect({ options, value, onChange, invalid: bad, placeholder = "Select…" }: { options: { id: string; name: string }[]; value: string[]; onChange: (v: string[]) => void; invalid?: boolean; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const chosen = options.filter((o) => value.includes(o.id));
  const shown = q ? options.filter((o) => o.name.toLowerCase().includes(q.trim().toLowerCase())) : options;
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`flex min-h-10 w-full items-center gap-2 py-1.5 pr-9 text-left ${controlLook} ${bad ? invalid : ""}`}
      >
        {chosen.length === 0 ? (
          <span className="py-0.5 text-slate-400">{placeholder}</span>
        ) : (
          <span className="flex flex-wrap gap-1">
            {chosen.map((o) => (
              <span key={o.id} className="rounded-full bg-coral/15 px-2 py-0.5 text-xs font-medium text-coral ring-1 ring-coral/30">
                {o.name}
              </span>
            ))}
          </span>
        )}
        <Icon name="chevronRight" className={`pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-400 transition-transform ${open ? "-rotate-90" : "rotate-90"}`} />
      </button>
      {open && (
        // preventDefault keeps the surrounding <label> from re-clicking the trigger.
        <div onClick={(e) => e.preventDefault()} className="absolute inset-x-0 z-30 mt-1.5 overflow-hidden rounded-lg bg-white shadow-[var(--shadow-card)] ring-1 ring-pearl/15">
          {options.length > 8 && (
            <div className="border-b border-pearl/10 p-2">
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className={`${control} h-9`} />
            </div>
          )}
          <ul role="listbox" aria-multiselectable className="max-h-60 overflow-y-auto py-1">
            {shown.length === 0 && <li className="px-3 py-2 text-xs text-slate-400">No matches</li>}
            {shown.map((o) => {
              const on = value.includes(o.id);
              return (
                <li key={o.id} role="option" aria-selected={on}>
                  <button type="button" onClick={() => toggle(o.id)} className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-pearl hover:bg-pearl/[0.06]">
                    <span className={`grid size-4 shrink-0 place-items-center rounded ring-1 ring-inset ${on ? "bg-coral text-white ring-coral" : "ring-pearl/30"}`}>
                      {on && <Icon name="check" className="size-3" />}
                    </span>
                    {o.name}
                  </button>
                </li>
              );
            })}
          </ul>
          {value.length > 0 && (
            <div className="flex items-center justify-between border-t border-pearl/10 px-3 py-2 text-xs">
              <span className="text-slate-400">{value.length} selected</span>
              <button type="button" onClick={() => onChange([])} className="font-medium text-coral hover:underline">
                Clear
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Free-text tag entry (Enter or comma to add). */
export function TagInput({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const t = draft.trim().replace(/,$/, "");
    if (t && !value.includes(t)) onChange([...value, t]);
    setDraft("");
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-[var(--radius-control)] bg-ink-950/50 p-1.5 ring-1 ring-inset ring-pearl/[0.12] focus-within:ring-2 focus-within:ring-coral">
      {value.map((t) => (
        <span key={t} className="inline-flex items-center gap-1 rounded bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-800">
          {t}
          <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter((x) => x !== t))} className="text-brand-500 hover:text-brand-800">
            ×
          </button>
        </span>
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            add();
          } else if (e.key === "Backspace" && !draft && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={add}
        placeholder={value.length ? "" : placeholder}
        className="min-w-24 flex-1 border-0 bg-transparent px-1.5 py-1 text-sm outline-none focus:ring-0"
      />
    </div>
  );
}

export function FormSection({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="grid gap-x-8 gap-y-4 border-b border-slate-200 py-6 first:pt-0 last:border-0 md:grid-cols-3">
      <div>
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        {description && <p className="mt-1 text-xs leading-relaxed text-slate-500">{description}</p>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 md:col-span-2">{children}</div>
    </section>
  );
}
