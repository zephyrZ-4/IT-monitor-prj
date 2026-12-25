import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { AdminSectionLayout, type AdminNavGroup } from "@/components/admin-section-layout";
import { ApprovalPolicyForm } from "@/components/approval-settings";
import { SubmitterRulesForm } from "@/components/submitter-rules-form";
import { MailSettingsPanel } from "@/components/mail-settings-panel";
import { getAdmin } from "@/lib/auth";
import { approvalPolicy, approverAccounts } from "@/lib/approval-settings";
import { pool } from "@/lib/db";
import { isConfigurableTicketType, isTemplateId, ticketTypeLabel } from "@/lib/ticket-types";
import { ticketTypeLabels } from "@/lib/ticket-catalog";
import { listSubmitterRules } from "@/lib/submitter-rules";
import { mailConfiguration } from "@/lib/mail-settings";

export const dynamic = "force-dynamic";

const groups: AdminNavGroup[] = [
  { label: "这张工单", items: [
    { id: "approval", label: "审批" },
    { id: "submitter", label: "提单人" },
    { id: "mail", label: "通知" },
  ] },
];

export default async function TicketRulesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ section?: string }> }) {
  if (!(await getAdmin())) redirect("/admin/login");
  const { id } = await params;
  if (!isConfigurableTicketType(id)) notFound();
  if (isTemplateId(id)) redirect("/admin/ticket-settings/templates/" + id + "?step=rules");
  const requested = (await searchParams).section;
  const section = requested === "submitter" || requested === "mail" ? requested : "approval";
  const labels = await ticketTypeLabels();
  const title = ticketTypeLabel(id, labels);
  return <Shell title="工单规则" subtitle={title} admin>
    <p className="muted" style={{ marginTop: 0 }}><Link className="link" href="/admin/ticket-settings">返回工单目录</Link></p>
    <AdminSectionLayout groups={groups} current={section} basePath={"/admin/ticket-settings/rules/" + id}>
      {section === "approval" && <ApprovalPolicyForm lockType type={id} initialPolicy={await approvalPolicy(pool(), id)} accounts={await approverAccounts()}/>}
      {section === "submitter" && <SubmitterRulesForm lockType initialType={id} rules={await listSubmitterRules()}/>}
      {section === "mail" && <MailSettingsPanel panel="rules" fixedType={id} config={await mailConfiguration()}/>}
    </AdminSectionLayout>
  </Shell>;
}
