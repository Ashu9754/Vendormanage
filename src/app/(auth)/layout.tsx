import { FullLogo, Icon } from "@/components/icons";

/** What the portal does, in the order work flows through it. */
const FLOW: { icon: string; title: string; body: string }[] = [
  { icon: "candidates", title: "Annotators and vendor partners", body: "Registration, approval, and language and skill profiles for every annotator." },
  { icon: "work", title: "Tasks and quality control", body: "Assign work by project and language, review it, send it back for rework, approve it." },
  { icon: "reports", title: "Client report matching", body: "Import client sheets and match every row to a task through its external ID." },
  { icon: "finance", title: "Accurate payouts", body: "Rates, payables, two-person approval and a full payment history." },
];

/** Every record carries one of these permanent IDs: they are the product's common language. */
const IDS = ["CAND-0001", "VND-0001", "TSB-PRJ-0001", "ASN-00001", "PAY-00001"];

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <aside className="relative hidden overflow-hidden border-r border-line bg-ink-950 px-12 py-10 text-pearl lg:flex lg:flex-col lg:justify-between">
        {/* The sunrise behind the logo, and a cool blue counter-light at the bottom. */}
        <div aria-hidden className="pointer-events-none absolute -top-40 left-1/2 size-[640px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(242_138_18/0.22),transparent)]" />
        <div aria-hidden className="pointer-events-none absolute -bottom-48 -right-32 size-[520px] rounded-full bg-[radial-gradient(closest-side,rgb(30_136_210/0.16),transparent)]" />
        <div className="relative">
          <FullLogo className="mx-auto h-auto w-full max-w-[260px] drop-shadow-[0_10px_40px_rgb(242_138_18/0.18)]" />
        </div>
        <div className="relative max-w-lg">
          <p className="text-xs font-medium text-coral">Data annotation management</p>
          <h1 className="mt-2 text-[26px] font-semibold leading-[1.25] tracking-tight">
            Every annotation task, from{" "}
            <span className="bg-sunrise bg-clip-text text-transparent">first assignment to final payout.</span>
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-500">
            One place for TSB&apos;s annotation projects: the people doing the work, the quality checks on it, the client reports that confirm it and the payments that close it.
          </p>
          <ul className="mt-8 space-y-4">
            {FLOW.map((f) => (
              <li key={f.title} className="flex gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-[var(--radius-control)] bg-coral/10 text-coral ring-1 ring-coral/25">
                  <Icon name={f.icon} className="size-4" />
                </span>
                <div>
                  <div className="text-sm font-medium text-pearl">{f.title}</div>
                  <div className="text-[13px] text-slate-500">{f.body}</div>
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-8 flex flex-wrap gap-2" aria-label="Permanent record IDs">
            {IDS.map((id) => (
              <span key={id} className="rounded-[var(--radius-chip)] bg-pearl/[0.04] px-2 py-1 font-mono text-[11px] text-slate-500 ring-1 ring-line">{id}</span>
            ))}
          </div>
        </div>
        <p className="relative text-xs text-slate-400">© {new Date().getFullYear()} TSB Technologies</p>
      </aside>
      <main className="flex items-center justify-center px-6 py-12 sm:px-10">
        <div className="w-full max-w-md">
          <div className="mb-8 text-center lg:hidden">
            <FullLogo className="mx-auto h-auto w-40" />
            <p className="mt-4 text-sm text-slate-500">Data annotation projects, quality control and payouts in one place.</p>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
