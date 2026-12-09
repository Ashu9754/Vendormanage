import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { LinkButton } from "@/components/ui/button";
import { Pill, StatusBadge } from "@/components/ui/badge";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Card, Code, PageHeader, StatCard } from "@/components/ui/layout";
import { Table, Td } from "@/components/ui/table";
import { Icon } from "@/components/icons";
import { requirePageActor } from "@/lib/auth/session";
import { fmtDate, fmtDateTime, fmtMoney, humanize, plural } from "@/lib/format";
import { dashboardStats, type DashboardStats } from "@/lib/services/dashboard";

export const metadata: Metadata = { title: "Dashboard" };

const n = (v: string | number) => Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const m = (v: string) => fmtMoney(v);
type Work = { records: number; submitted: string; approved: string; rejected: string; rework: string; finalApproved: string; pendingQc: number; reworkPending: number; rejectedRecords: number };

function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="mt-6">
      <div className="mb-3 flex items-center justify-between"><h2 className="text-base font-semibold text-slate-900">{title}</h2>{action}</div>
      {children}
    </section>
  );
}

function WorkTiles({ w, link = "/work" }: { w: Work; link?: string }) {
  return (
    <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
      <StatCard label="Submitted (qty)" value={n(w.submitted)} hint={`${plural(w.records, "work record")}`} href={link} />
      <StatCard label="Approved (qty)" value={n(w.approved)} href={`${link}?status=APPROVED`} />
      <StatCard label="Final approved (qty)" value={n(w.finalApproved)} href={`${link}?status=FINAL_APPROVED`} />
      <StatCard label="Pending QC" value={w.pendingQc} hint="records" href={`${link}?status=QC_PENDING`} tone={w.pendingQc ? "warning" : "default"} />
      <StatCard label="Rework pending" value={w.reworkPending} hint={`${n(w.rework)} qty in rework`} href={`${link}?status=REWORK_REQUIRED`} tone={w.reworkPending ? "warning" : "default"} />
      <StatCard label="Rejected" value={w.rejectedRecords} hint={`${n(w.rejected)} qty`} href={`${link}?status=REJECTED`} />
    </div>
  );
}

function Payments({ payables, txns }: { payables: { id: string; code: string; status: string; finalPayable: string; paidAmount: string; pendingAmount: string; project: { code: string } }[]; txns: { id: string; code: string; amount: string; paymentDate: Date; method: string }[] }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title="Payments" padded={false}>
        {payables.length === 0 ? <EmptyState title="No payments yet" description="Payments are created after final-approved work is processed by Finance." /> : (
          <Table head={["Payment", "Project", "Payable", "Paid", "Pending", "Status"]}>
            {payables.map((p) => <tr key={p.id}><Td><Code>{p.code}</Code></Td><Td className="text-xs">{p.project.code}</Td><Td className="tabular">{m(p.finalPayable)}</Td><Td className="tabular text-emerald-700">{m(p.paidAmount)}</Td><Td className="tabular">{m(p.pendingAmount)}</Td><Td><StatusBadge status={p.status} /></Td></tr>)}
          </Table>
        )}
      </Card>
      <Card title="Payment history" padded={false}>
        {txns.length === 0 ? <EmptyState title="No payments received yet" /> : (
          <Table head={["Transaction", "Date", "Method", "Amount"]}>
            {txns.map((t) => <tr key={t.id}><Td><Code>{t.code}</Code></Td><Td className="text-xs">{fmtDate(t.paymentDate)}</Td><Td className="text-xs">{humanize(t.method)}</Td><Td className="tabular font-medium text-emerald-700">{m(t.amount)}</Td></tr>)}
          </Table>
        )}
      </Card>
    </div>
  );
}

function Financials({ rows }: { rows: { id: string; code: string; name: string; currency: string; revenue: string | null; candidate: string; vendor: string; margin: string | null }[] }) {
  // Client revenue and margin come back as null for everyone but the Super Admin.
  const billing = rows.some((r) => r.revenue !== null);
  return (
    <Card padded={false} title="Project financial summary">
      {rows.length === 0 ? <EmptyState title="No eligible (final-approved) work yet" /> : (
        <Table head={["Project", ...(billing ? ["Client revenue"] : []), "Candidate payable", "Vendor payable", ...(billing ? ["Margin"] : [])]}>
          {rows.map((p) => <tr key={p.id}><Td><Link href={`/projects/${p.id}`} className="font-medium hover:text-brand-700">{p.code}</Link><div className="text-xs text-slate-500">{p.name}</div></Td>{p.revenue !== null && <Td className="tabular">{fmtMoney(p.revenue, p.currency)}</Td>}<Td className="tabular">{fmtMoney(p.candidate, p.currency)}</Td><Td className="tabular">{fmtMoney(p.vendor, p.currency)}</Td>{p.margin !== null && <Td className={`tabular font-medium ${Number(p.margin) < 0 ? "text-red-600" : "text-emerald-700"}`}>{fmtMoney(p.margin, p.currency)}</Td>}</tr>)}
        </Table>
      )}
    </Card>
  );
}

function RecentProjects({ items }: { items: DashboardStats["recentProjects"] }) {
  return (
    <Card title="Recently updated projects" padded={false} actions={<Link href="/projects" className="text-xs font-medium text-brand-600">View all</Link>}>
      {items.length === 0 ? <EmptyState title="No projects to show" /> : (
        <ul className="divide-y divide-slate-100">
          {items.map((p) => (
            <li key={p.id}><Link href={`/projects/${p.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50"><div className="min-w-0"><div className="truncate font-medium">{p.name}</div><div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500"><Code>{p.code}</Code>{p.client.name}</div></div><StatusBadge status={p.status} /></Link></li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export default async function DashboardPage() {
  const actor = await requirePageActor();
  const s = await dashboardStats(actor);
  // Seeded accounts are named after their role ("Super Admin"): greet those by full name, not "Super".
  const first = actor.name.trim().split(/\s+/)[0];
  const hello = `Welcome back, ${["Super", "Admin", "Project", "Finance"].includes(first) ? actor.name : first}`;

  if (s.kind === "admin") {
    const ps = s.projectsByStatus as Record<string, number>;
    return (
      <>
        <PageHeader title={hello} subtitle={s.superAdmin ? "Super Admin · platform overview" : "Operations overview"} actions={<><LinkButton href="/projects/bulk/new" variant="secondary"><Icon name="upload" />Bulk assign</LinkButton><LinkButton href="/projects/new"><Icon name="plus" />New project</LinkButton></>} />
        {(s.unmappedIds > 0 || s.failedImports > 0 || s.pendingCandidates + s.pendingVendors > 0) && (
          <div className="space-y-2">
            {s.pendingCandidates + s.pendingVendors > 0 && <Alert tone="info" title={`${[s.pendingCandidates ? `${s.pendingCandidates} ${s.pendingCandidates === 1 ? "candidate" : "candidates"}` : "", s.pendingVendors ? `${s.pendingVendors} ${s.pendingVendors === 1 ? "vendor" : "vendors"}` : ""].filter(Boolean).join(" and ")} awaiting approval`}><Link href="/candidates?status=PENDING_APPROVAL" className="underline">Review registrations</Link></Alert>}
            {s.unmappedIds > 0 && <Alert tone="warning" title={`${plural(s.unmappedIds, "unmapped external ID", "unmapped external IDs")}`}>Client report rows are waiting for manual mapping. <Link href="/external-ids?tab=unmapped" className="underline">Open the queue</Link></Alert>}
            {s.failedImports > 0 && <Alert tone="warning" title={`${plural(s.failedImports, "import")} with failed rows`}><Link href="/projects/bulk?status=PARTIALLY_SUCCESSFUL" className="underline">Bulk assignments</Link> · <Link href="/reports?status=PARTIALLY_SUCCESSFUL" className="underline">Client reports</Link></Alert>}
          </div>
        )}
        <Section title="Organisation">
          <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
            <StatCard label="Candidates" value={n(s.candidates)} hint={`${s.pendingCandidates} pending approval`} href="/candidates" />
            <StatCard label="Vendors" value={n(s.vendors)} hint={`${s.pendingVendors} pending approval`} href="/vendors" />
            <StatCard label="Projects" value={s.projects} href="/projects" />
            <StatCard label="Active projects" value={ps.ACTIVE ?? 0} href="/projects?status=ACTIVE" />
            <StatCard label="Completed projects" value={ps.COMPLETED ?? 0} href="/projects?status=COMPLETED" />
            <StatCard label="Active users" value={Object.values(s.users as Record<string, number>).reduce((a, b) => a + b, 0)} hint={Object.entries(s.users as Record<string, number>).map(([r, c]) => `${c} ${humanize(r).toLowerCase()}`).join(" · ")} href={s.superAdmin ? "/users" : undefined} />
          </div>
        </Section>
        <Section title="Work & QC" action={<Link href="/work" className="text-xs font-medium text-brand-600">Work & QC</Link>}><WorkTiles w={s.work} /></Section>
        <Section title="Finance" action={<Link href="/finance" className="text-xs font-medium text-brand-600">Finance</Link>}>
          <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
            {s.money.revenue !== null && <StatCard label="Client revenue" value={m(s.money.revenue)} hint="final-approved work" />}
            <StatCard label="Candidate payable" value={m(s.money.candidatePayable)} />
            <StatCard label="Vendor payable" value={m(s.money.vendorPayable)} />
            {s.money.margin !== null && <StatCard label="TSB margin" value={m(s.money.margin)} tone={Number(s.money.margin) < 0 ? "warning" : "default"} />}
            <StatCard label="Paid" value={m(s.money.paid)} href="/finance/reports?type=payment-history" />
            <StatCard label="Pending" value={m(s.money.pending)} href="/finance/reports?type=pending-payments" />
          </div>
        </Section>
        <Section title="Data operations">
          <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
            <StatCard label="Unmapped external IDs" value={s.unmappedIds} href="/external-ids?tab=unmapped" tone={s.unmappedIds ? "warning" : "default"} />
            <StatCard label="Imports with failures" value={s.failedImports} href="/projects/bulk" tone={s.failedImports ? "warning" : "default"} />
            <StatCard label="Bulk imports (30 days)" value={s.bulk30d.imports} hint={`${n(s.bulk30d.rows)} rows`} href="/projects/bulk" />
            <StatCard label="Assignments created" value={n(s.bulk30d.created)} hint={`${n(s.bulk30d.updated)} updated (30 days)`} />
            <StatCard label="Duplicates skipped" value={n(s.bulk30d.duplicates)} hint="30 days" />
            <StatCard label="Rows failed" value={n(s.bulk30d.failed)} hint="30 days" tone={s.bulk30d.failed ? "warning" : "default"} />
          </div>
        </Section>
        {s.superAdmin && "health" in s && s.health && (
          <Section title="System health">
            <div className="grid gap-6 lg:grid-cols-2">
              <Card title="Services">
                <dl className="grid grid-cols-2 gap-y-2 text-sm">
                  {[
                    ["Database", `${s.health.db} (${s.health.dbMs} ms)`, s.health.db === "ok"],
                    ["Redis / queue", s.health.redis, s.health.redis === "ok" || s.health.redis.startsWith("not")],
                    ["Queue jobs", s.health.queue ? `${s.health.queue.waiting ?? 0} waiting · ${s.health.queue.active ?? 0} active · ${s.health.queue.failed ?? 0} failed` : "—", true],
                    ["Stuck imports (>15 min)", String(s.health.stuckJobs), s.health.stuckJobs === 0],
                    ["Email (SMTP)", s.health.smtp, s.health.smtp === "configured"],
                    ["Emails queued / failed", `${s.health.pendingEmails} / ${s.health.failedEmails}`, s.health.failedEmails === 0],
                    ["Latest migration", s.health.lastMigration ?? "—", true],
                  ].map(([k, v, ok]) => <div key={String(k)} className="contents"><dt className="text-slate-500">{k}</dt><dd className={ok ? "text-slate-800" : "font-medium text-amber-700"}>{String(v)}</dd></div>)}
                </dl>
              </Card>
              <Card title="Recent audit events" padded={false} actions={<Link href="/audit" className="text-xs font-medium text-brand-600">Audit log</Link>}>
                <ul className="divide-y divide-slate-100 text-sm">
                  {"audit" in s && s.audit?.map((a) => <li key={a.id} className="flex justify-between gap-3 px-5 py-2"><span><Code>{a.action}</Code> <span className="text-xs text-slate-500">{a.entityType}</span></span><span className="text-xs text-slate-500">{a.actor?.name ?? "System"} · {fmtDateTime(a.createdAt)}</span></li>)}
                </ul>
              </Card>
            </div>
          </Section>
        )}
        <div className="mt-6"><RecentProjects items={s.recentProjects} /></div>
      </>
    );
  }

  if (s.kind === "pm")
    return (
      <>
        <PageHeader title={hello} subtitle="Your projects" actions={<LinkButton href="/projects/new"><Icon name="plus" />New project</LinkButton>} />
        <div className="grid gap-4 sm:grid-cols-4">
          <StatCard label="Assigned projects" value={s.projects} hint={`${(s.projectsByStatus as Record<string, number>).ACTIVE ?? 0} active`} href="/projects" />
          <StatCard label="Candidates" value={s.candidates} hint="with active assignments" />
          <StatCard label="Vendors" value={s.vendors} hint="vendor assignments" />
          <StatCard label="Pending QC" value={s.work.pendingQc} href="/work?status=QC_PENDING" tone={s.work.pendingQc ? "warning" : "default"} />
        </div>
        <Section title="Work & QC"><WorkTiles w={s.work} /></Section>
        <Section title="Finance"><Financials rows={s.financials} /></Section>
        <div className="mt-6"><RecentProjects items={s.recentProjects} /></div>
      </>
    );

  if (s.kind === "finance") {
    const f = s.fin;
    return (
      <>
        <PageHeader title={hello} subtitle="Finance overview" actions={<LinkButton href="/finance">Open Finance</LinkButton>} />
        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <StatCard label="Candidate payables" value={m(f.candidatePayable)} hint={`${m(f.candidatePending)} pending`} href="/finance/payments?recipientType=CANDIDATE" />
          <StatCard label="Vendor payables" value={m(f.vendorPayable)} hint={`${m(f.vendorPending)} pending`} href="/finance/payments?recipientType=VENDOR" />
          <StatCard label="Paid amount" value={m(f.totalPaid)} href="/finance/reports?type=payment-history" />
          <StatCard label="Pending amount" value={m(f.pendingTotal)} href="/finance/reports?type=pending-payments" />
          <StatCard label="On hold" value={m(f.onHold)} href="/finance/payments?status=ON_HOLD" />
          <StatCard label="Adjustments to approve" value={f.pendingAdjustments} href="/finance/adjustments?status=PENDING_APPROVAL" tone={f.pendingAdjustments ? "warning" : "default"} />
        </div>
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <Card title="Payment batches" padded={false} actions={<Link href="/finance/batches" className="text-xs font-medium text-brand-600">Batches</Link>}>
            {f.batches.length === 0 ? <EmptyState title="No batches yet" /> : <Table head={["Status", "Batches", "Total"]}>{f.batches.map((b) => <tr key={b.status}><Td><StatusBadge status={b.status} /></Td><Td className="tabular">{b.count}</Td><Td className="tabular">{m(b.total)}</Td></tr>)}</Table>}
          </Card>
          <Card title="Recent payments" padded={false} actions={<Link href="/finance/reports?type=payment-history" className="text-xs font-medium text-brand-600">Payment history</Link>}>
            {s.recent.length === 0 ? <EmptyState title="No payments recorded" /> : <Table head={["Txn", "Date", "Recipient", "Amount"]}>{s.recent.map((t) => <tr key={t.id}><Td><Link href={`/finance/payments/${t.payable.id}`}><Code>{t.code}</Code></Link></Td><Td className="text-xs">{fmtDate(t.paymentDate)}</Td><Td className="text-xs">{t.payable.candidate?.fullName ?? t.payable.vendor?.name}</Td><Td className="tabular">{m(t.amount)}</Td></tr>)}</Table>}
          </Card>
        </div>
        <Card className="mt-6" title="Adjustments" padded={false} actions={<Link href="/finance/adjustments" className="text-xs font-medium text-brand-600">All adjustments</Link>}>
          {f.adjustments.length === 0 ? <EmptyState title="No adjustments" /> : <Table head={["Type", "Status", "Count", "Net"]}>{f.adjustments.map((a) => <tr key={a.type + a.status}><Td>{humanize(a.type)}</Td><Td><StatusBadge status={a.status} /></Td><Td className="tabular">{a.count}</Td><Td className="tabular">{m(a.total)}</Td></tr>)}</Table>}
        </Card>
      </>
    );
  }

  if (s.kind === "vendor") {
    if (!s.vendor) return <EmptyState title="No vendor profile is linked to this account" />;
    return (
      <>
        <PageHeader title={hello} subtitle={<span className="flex flex-wrap items-center gap-2">{s.vendor.name} · Vendor ID <Code>{s.vendor.code}</Code><StatusBadge status={s.vendor.status} /></span>} actions={<div className="flex gap-2"><LinkButton href="/team-payouts" variant="secondary"><Icon name="finance" />Team payouts</LinkButton><LinkButton href="/candidates/new"><Icon name="plus" />Add team member</LinkButton></div>} />
        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <StatCard label="Team members" value={s.teamSize} hint={`${s.team.ACTIVE ?? 0} active · ${s.team.PENDING_APPROVAL ?? 0} pending`} href="/candidates" />
          <StatCard label="Assigned projects" value={s.projects.length} href="/projects" />
          <StatCard label="Vendor payable (earned)" value={m(s.money.earned)} />
          <StatCard label="Paid" value={m(s.money.paid)} />
          <StatCard label="Pending" value={m(s.money.pending)} />
          <StatCard label="Pending QC" value={s.work.pendingQc} href="/work?status=QC_PENDING" />
        </div>
        <Section title="Work"><WorkTiles w={s.work} /></Section>
        <Section title="Candidate-level work">
          <Card padded={false}>
            {s.perCandidate.length === 0 ? <EmptyState title="No work recorded for your team yet" /> : (
              <Table head={["Candidate", "Records", "Submitted", "Approved", "Rejected", "Rework", "Final approved", "Vendor payout", "Team payout"]}>
                {s.perCandidate.map((p) => <tr key={p.candidate?.id}><Td>{p.candidate?.fullName}<div className="text-xs text-slate-500">{p.candidate?.code}</div></Td><Td className="tabular">{p.records}</Td><Td className="tabular">{n(p.submitted)}</Td><Td className="tabular">{n(p.approved)}</Td><Td className="tabular">{n(p.rejected)}</Td><Td className="tabular">{n(p.rework)}</Td><Td className="tabular font-medium">{n(p.finalApproved)}</Td><Td className="tabular">{m(p.vendorPayout)}</Td><Td className="tabular">{m(p.teamPayout)}</Td></tr>)}
              </Table>
            )}
          </Card>
        </Section>
        <Section title="Payments from TSB"><Payments payables={s.payables} txns={s.txns} /></Section>
      </>
    );
  }

  // Candidate
  if (!s.candidate) return <EmptyState title="No candidate profile is linked to this account" />;
  return (
    <>
      <PageHeader title={hello} subtitle={<span className="flex flex-wrap items-center gap-2">Candidate ID <Code>{s.candidate.code}</Code><StatusBadge status={s.candidate.status} />{s.candidate.vendor && <span>· via {s.candidate.vendor.name}</span>}<span>· {s.candidate.languages.join(", ")}</span></span>} actions={<LinkButton href="/profile" variant="secondary">My profile</LinkButton>} />
      {s.candidate.status === "ACTIVE" && !s.candidate.paymentOnFile && <div className="mb-6"><Alert tone="info" title="Add your payment details">Add a bank account or UPI ID on <Link href="/profile/edit" className="font-medium underline">your profile</Link> so {s.paidBy ?? "TSB"} can pay you.</Alert></div>}
      <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <StatCard label="Assigned projects" value={new Set(s.assignments.map((a) => a.project.id)).size} hint={`${plural(s.assignments.length, "assignment")}`} />
        <StatCard label="Final approved (qty)" value={n(s.work.finalApproved)} href="/work?status=FINAL_APPROVED" />
        <StatCard label="Total earned" value={m(s.money.earned)} hint={s.paidBy ? `paid by ${s.paidBy}` : "from final-approved work"} href={s.paidBy ? "/earnings" : undefined} />
        <StatCard label="Amount paid" value={m(s.money.paid)} />
        <StatCard label="Pending amount" value={m(s.money.pending)} />
        <StatCard label="Rework pending" value={s.work.reworkPending} href="/work?status=REWORK_REQUIRED" tone={s.work.reworkPending ? "warning" : "default"} />
      </div>
      <Section title="My assignments">
        <Card padded={false}>
          {s.assignments.length === 0 ? <EmptyState title="No assignments yet" description="When you're assigned to a project it will appear here." /> : (
            <Table head={["Assignment ID", "Project", "Language", "Work type", "External ID", "Status"]}>
              {s.assignments.map((a) => <tr key={a.id}><Td><Code>{a.code}</Code></Td><Td><Link href={`/projects/${a.project.id}`} className="font-medium hover:text-brand-700">{a.project.name}</Link><div className="text-xs text-slate-500">{a.project.code}</div></Td><Td><Pill>{a.language}</Pill></Td><Td className="text-xs">{a.workType}</Td><Td className="font-mono text-xs">{a.externalCandidateId ?? "—"}<div className="font-sans text-slate-500">{a.platform ?? ""}</div></Td><Td><StatusBadge status={a.status} /></Td></tr>)}
            </Table>
          )}
        </Card>
      </Section>
      <Section title="My work"><WorkTiles w={s.work} /></Section>
      {s.paidBy ? (
        <Section title="Earnings & payments">
          <Card>
            <p className="text-sm text-slate-600">{s.paidBy} pays you for your work and sets your rate. See your rate, earnings and every payment they recorded on <Link href="/earnings" className="font-medium text-coral hover:underline">My Earnings</Link>.</p>
          </Card>
        </Section>
      ) : (
        <Section title="Earnings & payments"><Payments payables={s.payables} txns={s.txns} /></Section>
      )}
    </>
  );
}
