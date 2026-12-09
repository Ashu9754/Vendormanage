import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Icon } from "@/components/icons";
import { authPanelCompact } from "@/components/ui/layout";
import { getCurrentActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { vendorOptions } from "@/lib/services/vendors";
import { CandidateWizard, VendorWizard } from "./register-wizard";

export const metadata: Metadata = { title: "Register" };

const TYPES = [
  { key: "candidate", icon: "user", title: "Candidate", text: "Work on projects, get paid", tone: "bg-[#fff1e0] text-[#f36b00]" },
  { key: "vendor", icon: "building", title: "Vendor Partner", text: "Bring and manage your team", tone: "bg-[#eaf4ff] text-[#0878e8]" },
] as const;

export default async function RegisterPage({ searchParams }: PageProps<"/register">) {
  if (await getCurrentActor()) redirect("/dashboard");
  const sp = await searchParams;
  const type = sp.type === "vendor" ? "vendor" : "candidate";
  const [languages, vendors] = await Promise.all([
    prisma.language.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    vendorOptions(),
  ]);
  return (
    <div data-tall className={authPanelCompact}>
      <h2 className="font-display text-[26px] font-bold leading-tight tracking-tight text-[#102a56] sm:text-[30px]">Create your account</h2>
      <p className="mt-1 text-sm text-[#3d5170]">Takes about 2 minutes. TSB reviews every registration before access is granted.</p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="I am registering as">
        {TYPES.map((t) => {
          const on = type === t.key;
          return (
            <Link
              key={t.key}
              href={`/register?type=${t.key}`}
              role="radio"
              aria-checked={on}
              scroll={false}
              className={`relative flex items-center gap-3 rounded-xl px-3.5 py-3 text-left transition-[box-shadow,background-color] ${on ? "bg-[#fff8f0] shadow-[0_8px_22px_-14px_rgb(232_93_0/0.6)] ring-2 ring-[#ff8500]" : "bg-white ring-1 ring-[#dce7f5] hover:ring-[#0b62d6]/50"}`}
            >
              <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${t.tone}`}><Icon name={t.icon} className="size-5" /></span>
              <span className="min-w-0 pr-6">
                <span className="block text-[15px] font-bold text-[#102a56]">{t.title}</span>
                <span className="mt-0.5 block text-[13px] leading-snug text-[#526581]">{t.text}</span>
              </span>
              <span aria-hidden className={`absolute right-3 top-3 grid size-5 place-items-center rounded-full ${on ? "bg-[#ff8500] text-white" : "ring-[1.5px] ring-[#c3d3e8]"}`}>
                {on && <Icon name="check" className="size-3" strokeWidth={3} />}
              </span>
            </Link>
          );
        })}
      </div>

      <div className="mt-4 border-t border-[#dce7f5] pt-4">
        {type === "candidate" ? <CandidateWizard key="c" languages={languages} vendors={vendors} /> : <VendorWizard key="v" />}
      </div>
      <p className="mt-4 text-center text-sm text-[#526581]">
        Already registered?{" "}
        <Link href="/login" className="font-semibold text-[#0b4fc4] hover:underline">Sign in</Link>
      </p>
    </div>
  );
}
