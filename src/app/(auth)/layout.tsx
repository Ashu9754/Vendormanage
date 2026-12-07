import { FullLogo, Icon } from "@/components/icons";

const STATS: { icon: string; value: string; label: string }[] = [
  { icon: "team", value: "5,000+", label: "Freelancers" },
  { icon: "building", value: "50+", label: "Vendor Partners" },
];

/** Orange and blue sweeps in the four corners of the sign-in screens. */
function Corners() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* top left: orange */}
      <svg className="absolute -left-4 -top-4 h-[220px] w-[360px] sm:h-[260px] sm:w-[440px]" viewBox="0 0 440 260" preserveAspectRatio="none">
        <defs>
          <linearGradient id="tl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ff9a1f" /><stop offset="0.55" stopColor="#e5730a" stopOpacity="0.85" /><stop offset="1" stopColor="#b85404" stopOpacity="0" /></linearGradient>
          <linearGradient id="tl2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f28a12" stopOpacity="0.55" /><stop offset="1" stopColor="#f28a12" stopOpacity="0" /></linearGradient>
        </defs>
        <path d="M0 0H400C300 30 160 110 0 240Z" fill="url(#tl2)" />
        <path d="M0 0H250C170 40 90 100 0 190Z" fill="url(#tl)" />
      </svg>
      {/* top right: blue */}
      <svg className="absolute -right-4 -top-4 h-[240px] w-[260px] sm:h-[300px] sm:w-[340px]" viewBox="0 0 340 300" preserveAspectRatio="none">
        <defs>
          <linearGradient id="tr" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1e88d2" stopOpacity="0.5" /><stop offset="1" stopColor="#1e88d2" stopOpacity="0" /></linearGradient>
        </defs>
        <path d="M340 0V300C300 190 250 90 170 0Z" fill="url(#tr)" />
      </svg>
      {/* bottom left: blue */}
      <svg className="absolute -bottom-4 -left-4 h-[200px] w-[360px] sm:h-[240px] sm:w-[460px]" viewBox="0 0 460 240" preserveAspectRatio="none">
        <defs>
          <linearGradient id="bl" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#1e6fb5" stopOpacity="0.6" /><stop offset="1" stopColor="#1e88d2" stopOpacity="0" /></linearGradient>
        </defs>
        <path d="M0 60C140 70 290 140 420 240H0Z" fill="url(#bl)" />
      </svg>
      {/* bottom right: orange */}
      <svg className="absolute -bottom-4 -right-4 h-[220px] w-[300px] sm:h-[300px] sm:w-[400px]" viewBox="0 0 400 300" preserveAspectRatio="none">
        <defs>
          <linearGradient id="br" x1="1" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#ff9a1f" /><stop offset="0.5" stopColor="#e5730a" stopOpacity="0.8" /><stop offset="1" stopColor="#b85404" stopOpacity="0" /></linearGradient>
          <linearGradient id="br2" x1="1" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#1e88d2" stopOpacity="0.45" /><stop offset="1" stopColor="#1e88d2" stopOpacity="0" /></linearGradient>
        </defs>
        <path d="M400 20C330 140 220 240 60 300H400Z" fill="url(#br2)" />
        <path d="M400 110C350 200 280 260 170 300H400Z" fill="url(#br)" />
      </svg>
    </div>
  );
}

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="relative isolate min-h-screen overflow-clip bg-[#0b1220] text-pearl">
      <Corners />
      <div className="group relative mx-auto grid min-h-screen max-w-7xl items-center has-[[data-tall]]:items-start gap-10 px-6 py-12 short:py-6 sm:px-10 lg:grid-cols-2 lg:gap-16 lg:px-16">
        {/* Welcome: one centred column. */}
        <section className="hidden flex-col items-center text-center lg:flex lg:group-has-[[data-tall]]:sticky lg:group-has-[[data-tall]]:top-12">
          <FullLogo className="h-auto w-[240px] short:w-[180px] tiny:w-[150px]" />
          <span aria-hidden className="mt-4 h-[3px] w-14 rounded-full bg-coral short:mt-3" />
          <p className="mt-7 font-display text-lg font-semibold text-coral short:mt-4">Greetings from TSB Technologies!</p>
          <h1 className="mt-3 font-display text-[44px] font-bold leading-[1.15] tracking-tight xl:text-[50px] short:xl:text-[44px] tiny:text-[38px] tiny:xl:text-[40px]">
            Vendor &amp; Candidate
            <span className="block text-coral">Management Portal</span>
          </h1>
          <p className="mt-5 max-w-md text-lg leading-relaxed text-slate-600 short:mt-3 short:text-base">A unified platform for project reporting, task management, and timely payouts.</p>

          <dl className="mt-10 flex items-center gap-8 short:mt-6 xl:gap-10">
            {STATS.map((s, i) => (
              <div key={s.label} className="flex items-center gap-8 xl:gap-10">
                {i > 0 && <span aria-hidden className="h-16 w-px bg-pearl/25" />}
                <div className="flex items-center gap-4 text-left">
                  <span className="grid size-[68px] shrink-0 place-items-center rounded-xl bg-coral/[0.12] text-coral ring-1 ring-coral/25 short:size-14">
                    <Icon name={s.icon} className="size-9 short:size-7" />
                  </span>
                  <div>
                    <dt className="sr-only">{s.label}</dt>
                    <dd className="font-display text-[28px] font-bold leading-none">{s.value}</dd>
                    <dd className="mt-1.5 text-lg text-slate-600">{s.label}</dd>
                  </div>
                </div>
              </div>
            ))}
          </dl>

          <p className="mt-12 font-display text-2xl font-semibold tracking-tight short:mt-7 tiny:text-xl">
            Together We Grow. <span className="text-coral">Together We Succeed.</span>
          </p>
          <span aria-hidden className="mt-3 h-[3px] w-32 rounded-full bg-coral" />
        </section>

        <main className="mx-auto w-full max-w-xl">
          <div className="mb-8 text-center lg:hidden">
            <FullLogo className="mx-auto h-auto w-40" />
            <p className="mt-4 font-display text-sm font-semibold text-coral">Greetings from TSB Technologies!</p>
            <p className="mt-1 font-display text-xl font-bold">
              Vendor &amp; Candidate <span className="text-coral">Management Portal</span>
            </p>
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
