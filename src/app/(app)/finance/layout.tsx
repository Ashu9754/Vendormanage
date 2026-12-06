import { AccessDenied } from "@/components/ui/feedback";
import { requirePageActor } from "@/lib/auth/session";
import { can } from "@/lib/rbac";
import { FinanceNav } from "./finance-nav";

export default async function FinanceLayout({ children }: LayoutProps<"/finance">) {
  const actor = await requirePageActor();
  if (!can(actor.role, "finance:view")) return <AccessDenied message="Financial records are restricted to the Finance Team and Admins." />;
  return (
    <>
      <FinanceNav />
      {children}
    </>
  );
}
