import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CandidateForm } from "@/components/forms/candidate-form";
import { VendorForm } from "@/components/forms/vendor-form";
import { authPanel } from "@/components/ui/layout";
import { getCurrentActor } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { vendorOptions } from "@/lib/services/vendors";

export const metadata: Metadata = { title: "Register" };

export default async function RegisterPage({ searchParams }: PageProps<"/register">) {
  if (await getCurrentActor()) redirect("/dashboard");
  const sp = await searchParams;
  const type = sp.type === "vendor" ? "vendor" : "candidate";
  const [languages, vendors] = await Promise.all([
    prisma.language.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    vendorOptions(),
  ]);
  const tab = (t: string, label: string) => (
    <Link
      href={`/register?type=${t}`}
      aria-current={type === t ? "page" : undefined}
      className={`flex-1 rounded-md py-2 text-center text-sm font-medium transition ${type === t ? "bg-coral/15 text-coral shadow-sm ring-1 ring-coral/30" : "text-slate-500 hover:text-slate-800"}`}
    >
      {label}
    </Link>
  );
  return (
    <div data-tall className={authPanel}>
      <h2 className="font-display text-3xl font-semibold tracking-tight">Create your account</h2>
      <p className="mt-1 text-sm text-slate-500">Join as an annotator or as a vendor partner. TSB reviews every registration before access is granted.</p>
      <div className="mt-6 flex gap-1 rounded-lg bg-slate-100 p-1">
        {tab("candidate", "I'm a candidate")}
        {tab("vendor", "I'm a vendor partner")}
      </div>
      <div className="mt-8">
        {type === "candidate" ? <CandidateForm mode="register" languages={languages} vendors={vendors} showVendor /> : <VendorForm mode="register" />}
      </div>
      <p className="mt-8 text-center text-sm text-slate-500">
        Already registered?{" "}
        <Link href="/login" className="font-medium text-brand-600 hover:text-brand-800">Sign in</Link>
      </p>
    </div>
  );
}
