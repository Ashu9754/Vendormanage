"use client";
import { useState } from "react";

/**
 * Shows a masked value (e.g. a bank account number) with a button to reveal it, so the full
 * number is not on screen by default for anyone looking over the user's shoulder.
 */
export function RevealText({ value, masked, label = "number" }: { value: string; masked: string; label?: string }) {
  const [shown, setShown] = useState(false);
  return (
    <span className="inline-flex items-center gap-2">
      <span className="tabular font-mono">{shown ? value : masked}</span>
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-pressed={shown}
        aria-label={`${shown ? "Hide" : "Show"} full ${label}`}
        className="rounded-[var(--radius-chip)] px-1.5 py-0.5 text-xs font-medium text-brand-600 hover:bg-pearl/[0.06] hover:text-brand-800"
      >
        {shown ? "Hide" : "Show"}
      </button>
    </span>
  );
}
