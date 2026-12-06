import { Logo } from "@/components/icons";

/** Every record in the portal carries one of these permanent IDs: they are the product's common language. */
const IDS: [string, string, string][] = [
  ["Candidate", "CAND-0001", "Given at registration, kept for life"],
  ["Vendor partner", "VND-0001", "One per partner company"],
  ["Project", "TSB-PRJ-0001", "Client work, rates and managers"],
  ["Assignment", "ASN-00001", "A candidate on a project in one language"],
  ["Payment", "PAY-00001", "What is owed, paid and pending"],
];

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <aside className="hidden border-r border-line bg-ink-950 px-12 py-10 text-pearl lg:flex lg:flex-col lg:justify-between">
        <Logo />
        <div className="max-w-lg">
          <h1 className="text-[28px] font-semibold leading-[1.2] tracking-tight">Projects, people and payouts, traced from first assignment to final payment.</h1>
          <table className="mt-10 w-full text-left text-sm">
            <tbody className="divide-y divide-line border-y border-line">
              {IDS.map(([what, code, note]) => (
                <tr key={code}>
                  <th scope="row" className="whitespace-nowrap py-3 pr-6 align-top font-medium text-pearl">{what}</th>
                  <td className="whitespace-nowrap py-3 pr-6 align-top font-mono text-[13px] text-coral">{code}</td>
                  <td className="hidden py-3 align-top text-slate-500 xl:table-cell">{note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-slate-400">© {new Date().getFullYear()} TSB Technologies</p>
      </aside>
      <main className="flex items-center justify-center px-6 py-12 sm:px-10">
        <div className="w-full max-w-md">
          <Logo className="mb-10 text-pearl lg:hidden" />
          {children}
        </div>
      </main>
    </div>
  );
}
