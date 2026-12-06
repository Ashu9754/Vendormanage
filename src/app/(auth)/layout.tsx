import { FullLogo } from "@/components/icons";

const STATS: [string, string][] = [
  ["5,000+", "Freelancers"],
  ["50+", "Vendor partners"],
];

export default function AuthLayout({ children }: LayoutProps<"/">) {
  const year = new Date().getFullYear();
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <aside className="relative hidden overflow-hidden border-r border-line bg-ink-950 px-12 py-8 text-pearl lg:flex lg:flex-col">
        {/* The sunrise behind the logo, and a cool blue counter-light at the bottom. */}
        <div aria-hidden className="pointer-events-none absolute -top-40 left-1/2 size-[640px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(242_138_18/0.22),transparent)]" />
        <div aria-hidden className="pointer-events-none absolute -bottom-48 -right-32 size-[520px] rounded-full bg-[radial-gradient(closest-side,rgb(30_136_210/0.16),transparent)]" />

        {/* One centred column: logo, welcome, stats, motto. */}
        <div className="relative mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center text-center">
          <FullLogo className="h-auto w-full max-w-[210px] drop-shadow-[0_10px_40px_rgb(242_138_18/0.18)]" />

          <p className="mt-8 text-sm font-medium text-coral">Greetings from TSB Technologies!</p>
          <h1 className="mt-3 text-[28px] font-semibold leading-[1.2] tracking-tight">
            Welcome to our <span className="bg-sunrise bg-clip-text text-transparent">Vendor &amp; Candidate Management Portal</span>
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-slate-500">
            A unified platform designed to bring transparency to project reporting, task management, and timely payouts.
          </p>

          <dl className="mt-7 grid w-full grid-cols-2 gap-3">
            {STATS.map(([value, label]) => (
              <div key={label} className="relative overflow-hidden rounded-[var(--radius-card)] bg-white/60 px-4 py-4 shadow-[var(--shadow-card)] ring-1 ring-line">
                <span aria-hidden className="bg-brand-line absolute inset-x-0 top-0 h-px opacity-70" />
                <dt className="sr-only">{label}</dt>
                <dd className="tabular bg-sunrise bg-clip-text text-[26px] font-semibold tracking-tight text-transparent">{value}</dd>
                <dd className="mt-0.5 text-xs font-medium text-slate-500">{label}</dd>
              </div>
            ))}
          </dl>

          <p className="mt-6 text-sm leading-relaxed text-slate-500">
            With a growing network of <span className="font-medium text-pearl">5,000+ freelancers</span> and <span className="font-medium text-pearl">50+ vendor partners</span>, we believe in building strong partnerships, creating opportunities, and growing together.
          </p>

          <div className="mt-8 flex w-full items-center gap-3" aria-hidden>
            <span className="h-px flex-1 bg-linear-to-r from-transparent to-coral/50" />
            <span className="size-1.5 rotate-45 bg-coral" />
            <span className="h-px flex-1 bg-linear-to-l from-transparent to-electric/60" />
          </div>
          <p className="mt-4 text-base font-semibold tracking-tight">
            Together We Grow. <span className="bg-sunrise bg-clip-text text-transparent">Together We Succeed.</span>
          </p>
        </div>

        <p className="relative mt-6 text-center text-xs text-slate-400">© {year} TSB Technologies. All Rights Reserved.</p>
      </aside>
      <main className="flex items-center justify-center px-6 py-12 sm:px-10">
        <div className="w-full max-w-md">
          <div className="mb-8 text-center lg:hidden">
            <FullLogo className="mx-auto h-auto w-40" />
            <p className="mt-4 text-sm font-medium text-coral">Greetings from TSB Technologies!</p>
            <p className="mt-1 text-sm text-slate-500">Vendor &amp; Candidate Management Portal</p>
          </div>
          {children}
          <p className="mt-8 text-center text-xs text-slate-400 lg:hidden">© {year} TSB Technologies. All Rights Reserved.</p>
        </div>
      </main>
    </div>
  );
}
