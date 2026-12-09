import { FullLogo, Icon } from "@/components/icons";

const FEATURES: { icon: string; title: string; text: string; tone: string }[] = [
  { icon: "barChart", title: "Project Reporting", text: "Daily work and QC status in one view", tone: "bg-[#eaf4ff] text-[#0878e8]" },
  { icon: "clipboardCheck", title: "Task Management", text: "Assignments, rework and deadlines", tone: "bg-[#fff1e0] text-[#f36b00]" },
  { icon: "shieldCheck", title: "Secure Payouts", text: "Transparent, on-time payments", tone: "bg-[#e7f7ef] text-[#16a765]" },
];

const STATS: { icon: string; value: string; label: string }[] = [
  { icon: "team", value: "5,000+", label: "Freelancers" },
  { icon: "building", value: "50+", label: "Vendor Partners" },
];

/** Light, quiet backdrop: a soft blue wash with a hint of orange, no heavy decoration. */
function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute -left-40 -top-40 size-[520px] rounded-full bg-[#ff8500]/[0.07] blur-3xl" />
      <div className="absolute -right-32 top-1/4 size-[560px] rounded-full bg-[#0878e8]/[0.08] blur-3xl" />
      <div className="absolute -bottom-48 left-1/3 size-[480px] rounded-full bg-[#0878e8]/[0.05] blur-3xl" />
    </div>
  );
}

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="auth-light relative isolate min-h-screen overflow-clip bg-linear-to-br from-white via-[#f5f9ff] to-[#eaf4ff] text-[#102a56]">
      <Backdrop />
      <div className="group relative mx-auto grid min-h-screen max-w-7xl items-center gap-10 px-5 py-6 has-[[data-tall]]:items-start sm:py-10 sm:px-8 lg:grid-cols-[48fr_52fr] lg:gap-12 lg:px-12 lg:py-12 short:lg:py-6 xl:gap-16">
        {/* Branding (desktop) */}
        <section className="hidden lg:block lg:group-has-[[data-tall]]:sticky lg:group-has-[[data-tall]]:top-12">
          <FullLogo className="h-auto w-[168px] short:w-[136px] tiny:w-[116px]" />
          <span className="mt-7 inline-flex items-center gap-2 rounded-full bg-[#eaf4ff] px-3 py-1 text-xs font-semibold tracking-wide text-[#0878e8] ring-1 ring-[#0878e8]/15 short:mt-5">
            <span className="size-1.5 rounded-full bg-[#0878e8]" />
            Vendor &amp; Candidate Portal
          </span>
          <h1 className="mt-4 max-w-xl font-display text-[42px] font-bold leading-[1.12] tracking-tight text-[#102a56] xl:text-[46px] short:mt-3 short:text-[38px] short:xl:text-[40px] tiny:text-[34px] tiny:xl:text-[36px]">
            Manage Projects, Tasks &amp; Payouts — <span className="whitespace-nowrap text-[#ff8500]">All in One Place</span>
          </h1>
          <p className="mt-4 max-w-lg text-lg leading-relaxed text-[#526581] short:mt-3 short:text-base">A unified platform to work, collaborate and get paid faster.</p>

          <ul className="mt-8 grid max-w-xl grid-cols-3 gap-3 short:mt-6">
            {FEATURES.map((f) => (
              <li key={f.title} className="rounded-xl bg-white/80 p-4 ring-1 ring-[#dce7f5] transition-shadow hover:shadow-[0_8px_24px_-12px_rgb(8_120_232/0.25)] tiny:p-3">
                <span className={`grid size-10 place-items-center rounded-lg ${f.tone} tiny:size-9`}>
                  <Icon name={f.icon} className="size-5" />
                </span>
                <p className="mt-3 text-sm font-semibold text-[#102a56] tiny:mt-2">{f.title}</p>
                <p className="mt-1 text-xs leading-snug text-[#526581] tiny:hidden">{f.text}</p>
              </li>
            ))}
          </ul>

          <dl className="mt-8 flex items-center gap-8 short:mt-6">
            {STATS.map((s, i) => (
              <div key={s.label} className="flex items-center gap-8">
                {i > 0 && <span aria-hidden className="h-10 w-px bg-[#dce7f5]" />}
                <div className="flex items-center gap-3">
                  <span className="grid size-11 place-items-center rounded-full bg-white text-[#0878e8] ring-1 ring-[#dce7f5]">
                    <Icon name={s.icon} className="size-5" />
                  </span>
                  <div>
                    <dt className="sr-only">{s.label}</dt>
                    <dd className="font-display text-2xl font-bold leading-none text-[#102a56]">{s.value}</dd>
                    <dd className="mt-1 text-sm text-[#526581]">{s.label}</dd>
                  </div>
                </div>
              </div>
            ))}
          </dl>

          <p className="mt-8 font-display text-xl font-semibold tracking-tight text-[#102a56] short:mt-6">
            Work Together. <span className="text-[#ff8500]">Grow Together.</span>
          </p>
        </section>

        <main className="mx-auto w-full max-w-[480px] lg:justify-self-center">
          {/* Compact branding (mobile and tablet) */}
          <div className="mb-5 text-center sm:mb-7 lg:hidden">
            <FullLogo className="mx-auto h-auto w-24 sm:w-32" />
            <span className="mt-3 inline-flex rounded-full bg-[#eaf4ff] px-3 py-1 text-xs font-semibold text-[#0878e8]">Vendor &amp; Candidate Portal</span>
            <p className="mx-auto mt-3 max-w-md font-display text-[22px] font-bold leading-snug text-[#102a56] sm:text-[28px]">
              Projects, Tasks &amp; Payouts — <span className="whitespace-nowrap text-[#ff8500]">All in One Place</span>
            </p>
          </div>
          {children}
          <p className="mt-6 text-center font-display text-sm font-semibold text-[#526581] lg:hidden">
            Work Together. <span className="text-[#ff8500]">Grow Together.</span>
          </p>
        </main>
      </div>
    </div>
  );
}
