import { LinkButton } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto mt-16 max-w-md rounded-xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200">
      <h2 className="text-base font-semibold">Not found</h2>
      <p className="mt-1 text-sm text-slate-500">This record doesn&apos;t exist or you don&apos;t have access to it.</p>
      <LinkButton href="/dashboard" variant="secondary" className="mt-4">
        Back to dashboard
      </LinkButton>
    </div>
  );
}
