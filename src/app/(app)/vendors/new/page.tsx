import type { Metadata } from "next";
import { VendorForm } from "@/components/forms/vendor-form";
import { AccessDenied } from "@/components/ui/feedback";
import { Card, PageHeader } from "@/components/ui/layout";
import { requirePageActor } from "@/lib/auth/session";
import { can } from "@/lib/rbac";

export const metadata: Metadata = { title: "Add vendor" };

export default async function NewVendorPage() {
  const actor = await requirePageActor();
  if (!can(actor.role, "vendor:create") || actor.status !== "ACTIVE") return <AccessDenied />;
  return (
    <>
      <PageHeader title="Add vendor partner" subtitle="Admin-created vendors are approved immediately. A permanent VND ID is assigned on save." back={{ href: "/vendors", label: "Vendors" }} />
      <Card><VendorForm mode="create" /></Card>
    </>
  );
}
