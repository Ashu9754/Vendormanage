import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import { Alert } from "@/components/ui/feedback";
import { requirePageActor } from "@/lib/auth/session";
import { navFor, ROLE_LABELS } from "@/lib/rbac";
import { teamVendorOf } from "@/lib/services/team-payouts";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const actor = await requirePageActor();
  const roleLabel = ROLE_LABELS[actor.role];
  const viaVendor = actor.role === "CANDIDATE" && !!(await teamVendorOf(actor.candidateId));
  return (
    <div className="min-h-screen">
      <Sidebar items={navFor(actor.role, { viaVendor })} roleLabel={roleLabel} />
      <div className="lg:pl-64">
        <Topbar name={actor.name} email={actor.email} roleLabel={roleLabel} />
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          {actor.status === "PENDING" && (
            <div className="mb-6">
              <Alert tone="warning" title="Your account is awaiting approval">
                A TSB administrator will review your registration. You can view your profile meanwhile; other actions unlock once you&apos;re approved.
              </Alert>
            </div>
          )}
          {actor.status === "RESTRICTED" && (
            <div className="mb-6">
              <Alert tone="warning" title="Your account is restricted">
                You can view your information but cannot make changes. Contact TSB support for help.
              </Alert>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
