import { BrandLockup, Icon } from "@/components/icons";

const FEATURES: { icon: string; title: [string, string]; tone: string }[] = [
  { icon: "layers", title: ["Project", "Reporting"], tone: "text-[#0878e8]" },
  { icon: "checkSquare", title: ["Task", "Management"], tone: "text-[#ff8500]" },
  { icon: "wallet", title: ["Secure", "Payouts"], tone: "text-[#16a765]" },
];

const STATS: { icon: string; value: string; label: string }[] = [
  { icon: "team", value: "5,000+", label: "Freelancers" },
  { icon: "building", value: "50+", label: "Vendor Partners" },
];

/** Soft orange and blue sweeps in the corners, on a white-to-light-blue wash. */
function Corners() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <svg className="absolute left-0 top-0 h-[260px] w-[440px] max-sm:h-[150px] max-sm:w-[250px]" viewBox="0 0 440 260" preserveAspectRatio="none">
        <defs>
          <linearGradient id="a-tl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ff7a00" /><stop offset="1" stopColor="#ffb15c" stopOpacity="0.85" /></linearGradient>
          <linearGradient id="a-tl2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffd2a1" stopOpacity="0.9" /><stop offset="1" stopColor="#fff1e2" stopOpacity="0" /></linearGradient>
        </defs>
        <path d="M0 0H440C330 30 190 70 90 150 50 182 22 214 0 250Z" fill="url(#a-tl2)" />
        <path d="M0 0H330C240 26 140 68 70 130 40 156 18 186 0 215Z" fill="url(#a-tl)" />
      </svg>
      <svg className="absolute right-0 top-0 h-[300px] w-[420px] max-sm:h-[160px] max-sm:w-[220px]" viewBox="0 0 420 300" preserveAspectRatio="none">
        <defs>
          <linearGradient id="a-tr" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5aaaf5" stopOpacity="0.75" /><stop offset="1" stopColor="#cfe5fd" stopOpacity="0" /></linearGradient>
        </defs>
        <path d="M420 0V300C370 210 300 120 160 60 110 38 60 16 20 0Z" fill="url(#a-tr)" />
      </svg>
      <svg className="absolute bottom-0 left-0 h-[230px] w-[520px] max-sm:h-[120px] max-sm:w-[260px]" viewBox="0 0 520 230" preserveAspectRatio="none">
        <defs>
          <linearGradient id="a-bl" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#7cb9f7" stopOpacity="0.7" /><stop offset="1" stopColor="#dcecfd" stopOpacity="0" /></linearGradient>
        </defs>
        <path d="M0 40C90 30 200 70 300 140 360 180 420 210 500 230H0Z" fill="url(#a-bl)" />
      </svg>
      <svg className="absolute bottom-0 right-0 h-[300px] w-[520px] max-sm:h-[150px] max-sm:w-[260px]" viewBox="0 0 520 300" preserveAspectRatio="none">
        <defs>
          <linearGradient id="a-br" x1="1" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#4ea3f3" stopOpacity="0.85" /><stop offset="1" stopColor="#d5e9fd" stopOpacity="0" /></linearGradient>
          <linearGradient id="a-br2" x1="1" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#a9d0fa" stopOpacity="0.8" /><stop offset="1" stopColor="#eef6ff" stopOpacity="0" /></linearGradient>
        </defs>
        <path d="M520 10C470 120 380 210 200 300H520Z" fill="url(#a-br2)" />
        <path d="M520 120C480 200 420 260 330 300H520Z" fill="url(#a-br)" />
      </svg>
    </div>
  );
}

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="auth-light relative isolate min-h-screen overflow-clip bg-linear-to-br from-[#fbfdff] via-[#f5f9ff] to-[#e9f3ff] text-[#102a56]">
      <Corners />
      <div className="group relative mx-auto grid min-h-screen max-w-[1480px] items-center gap-10 px-5 py-6 has-[[data-tall]]:items-start sm:px-8 sm:py-10 lg:grid-cols-[50fr_50fr] lg:gap-10 lg:px-12 lg:py-10 short:lg:py-6 xl:gap-16 xl:px-16">
        {/* Branding (desktop) */}
        <section className="hidden flex-col items-center lg:flex lg:group-has-[[data-tall]]:sticky lg:group-has-[[data-tall]]:top-10">
          <BrandLockup markClassName="w-[118px] short:w-[96px] tiny:w-[82px]" textClassName="text-[19px] short:text-[16px] tiny:text-[14px]" />
          <span aria-hidden className="mt-3 h-[3px] w-14 rounded-full bg-[#ff8500] short:mt-2" />
          <span className="mt-7 rounded-full bg-[#e3efff] px-6 py-2 text-base font-semibold text-[#0b4fc4] short:mt-5 short:py-1.5 short:text-[15px] tiny:mt-4">Vendor &amp; Candidate Portal</span>
          <div className="mt-5 w-fit short:mt-4 tiny:mt-3">
            <h1 className="font-display text-[34px] font-bold leading-[1.18] tracking-[-0.02em] text-[#102a56] xl:text-[42px] 2xl:text-[46px] short:xl:text-[40px] tiny:text-[32px] tiny:xl:text-[36px]">
              Manage Projects, Tasks <br />&amp; Payouts — <span className="whitespace-nowrap text-[#ff8500]">All in One Place</span>
            </h1>
            <p className="mt-3 text-lg text-[#3d5170] xl:text-xl short:text-base short:xl:text-lg">A unified platform to work, collaborate and get paid faster.</p>
          </div>

          <ul className="mt-8 flex items-center gap-4 short:mt-6 tiny:mt-5 xl:gap-5">
            {FEATURES.map((f, i) => (
              <li key={f.title[0]} className="flex items-center gap-4 xl:gap-5">
                {i > 0 && <span aria-hidden className="h-12 w-px bg-[#dce7f5]" />}
                <div className="flex h-[124px] w-[148px] flex-col items-center justify-center rounded-2xl bg-white/85 text-center shadow-[0_6px_20px_-12px_rgb(16_42_86/0.18)] ring-1 ring-[#e3ecf7] transition-shadow hover:shadow-[0_10px_28px_-12px_rgb(8_120_232/0.3)] xl:w-[168px] short:h-[104px] tiny:h-[92px]">
                  <Icon name={f.icon} className={`size-9 short:size-8 tiny:size-7 ${f.tone}`} strokeWidth={1.8} />
                  <span className="mt-3 text-[15px] font-medium leading-tight text-[#102a56] short:mt-2">{f.title[0]}<br />{f.title[1]}</span>
                </div>
              </li>
            ))}
          </ul>

          <dl className="mt-8 flex items-center gap-10 short:mt-6 tiny:mt-5 xl:gap-14">
            {STATS.map((s, i) => (
              <div key={s.label} className="flex items-center gap-10 xl:gap-14">
                {i > 0 && <span aria-hidden className="h-14 w-px bg-[#dce7f5]" />}
                <div className="flex items-center gap-4">
                  <Icon name={s.icon} className="size-11 text-[#0878e8] short:size-9" strokeWidth={1.6} />
                  <div>
                    <dt className="sr-only">{s.label}</dt>
                    <dd className="font-display text-[32px] font-bold leading-none text-[#102a56] short:text-[28px]">{s.value}</dd>
                    <dd className="mt-1.5 text-lg text-[#3d5170] short:text-base">{s.label}</dd>
                  </div>
                </div>
              </div>
            ))}
          </dl>

          <p className="mt-9 font-display text-[28px] font-bold tracking-tight text-[#102a56] short:mt-6 short:text-2xl tiny:mt-5">
            Work Together. <span className="text-[#ff8500]">Grow Together.</span>
          </p>
          <span aria-hidden className="mt-2.5 h-[3px] w-32 rounded-full bg-[#ff8500]" />
        </section>

        <main className="mx-auto w-full max-w-[680px] lg:justify-self-center">
          {/* Compact branding (mobile and tablet) */}
          <div className="mb-5 flex flex-col items-center text-center sm:mb-7 lg:hidden">
            <BrandLockup markClassName="w-[76px] sm:w-[100px]" textClassName="text-[13px] sm:text-[16px]" />
            <span aria-hidden className="mt-2 h-[3px] w-10 rounded-full bg-[#ff8500]" />
            <span className="mt-3 rounded-full bg-[#e3efff] px-4 py-1 text-xs font-semibold text-[#0b4fc4] sm:text-sm">Vendor &amp; Candidate Portal</span>
            <p className="mt-3 max-w-md font-display text-[22px] font-bold leading-snug text-[#102a56] sm:text-[28px]">
              Projects, Tasks &amp; Payouts — <span className="whitespace-nowrap text-[#ff8500]">All in One Place</span>
            </p>
          </div>
          {children}
          <p className="mt-6 text-center font-display text-sm font-bold text-[#102a56] lg:hidden">
            Work Together. <span className="text-[#ff8500]">Grow Together.</span>
          </p>
        </main>
      </div>
    </div>
  );
}
