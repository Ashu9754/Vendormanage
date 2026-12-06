import type { Metadata } from "next";
import { VendorForm } from "@/components/forms/vendor-form";
import { AccessDenied } from "@/components/ui/feedback";
import { Card, PageHeader } from "@/components/ui/layout";
import { requirePageActor } from "@/lib/auth/session";
import { vendorInitial } from "@/lib/form-initial";
import { load } from "@/lib/page";
import { can } from "@/lib/rbac";
import { getVendor } from "@/lib/services/vendors";

export const metadata: Metadata = { title: "Edit vendor" };

export default async function EditVendorPage({ params }: PageProps<"/vendors/[id]/edit">) {
  const actor = await requirePageActor();
  const { id } = await params;
  const self = actor.vendorId === id;
  if (actor.status !== "ACTIVE" || (!can(actor.role, "vendor:update") && !self)) return <AccessDenied />;
  const res = await load(getVendor(actor, id));
  if (res.denied) return <AccessDenied />;
  const v = res.data;
  return (
    <>
      <PageHeader title={`Edit ${v.name}`} subtitle={`Permanent ID ${v.code} cannot be changed.`} back={{ href: `/vendors/${id}`, label: "Back to vendor" }} />
      <Card><VendorForm mode={self && !can(actor.role, "vendor:update") ? "self" : "edit"} id={id} initial={vendorInitial(v)} /></Card>
    </>
  );
}
