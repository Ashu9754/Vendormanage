"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS: [string, string][] = [
  ["/finance", "Overview"],
  ["/finance/payments", "Payment Management"],
  ["/finance/batches", "Payment Batches"],
  ["/finance/adjustments", "Adjustments"],
  ["/finance/rates", "Rate Management"],
  ["/finance/reports", "Reports"],
];

export function FinanceNav() {
  const path = usePathname();
  const active = TABS.filter(([h]) => path === h || path.startsWith(h + "/")).sort((a, b) => b[0].length - a[0].length)[0]?.[0];
  return (
    <nav aria-label="Finance" className="mb-6 flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 text-sm">
      {TABS.map(([href, label]) => (
        <Link key={href} href={href} aria-current={active === href ? "page" : undefined} className={`rounded-md px-3 py-1.5 font-medium ${active === href ? "bg-coral/15 text-coral shadow-sm ring-1 ring-coral/30" : "text-slate-500 hover:text-slate-800"}`}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
