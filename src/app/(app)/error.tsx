"use client";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto mt-16 max-w-md rounded-xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200">
      <h2 className="text-base font-semibold">Something went wrong</h2>
      <p className="mt-1 text-sm text-slate-500">The page could not be loaded. {error.digest && <span className="font-mono text-xs">Ref: {error.digest}</span>}</p>
      <Button className="mt-4" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
