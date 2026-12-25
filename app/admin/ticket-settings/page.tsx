import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { AdminSectionLayout, type AdminNavGroup } from "@/components/admin-section-layout";
import { TicketCatalogSettings } from "@/components/ticket-catalog-settings";
import { TicketSettingsForm } from "@/components/ticket-settings-form";
import { ApprovalAccounts } from "@/components/approval-settings";
import { MailSettingsPanel } from "@/components/mail-settings-panel";
import { MailRecords } from "@/components/mail-records";
import { getAdmin } from "@/lib/auth";
import { ticketSettings } from "@/lib/ticket-settings";
import { adminTicketCatalog, ticketTypeLabels } from "@/lib/ticket-catalog";
import { approverAccounts } from "@/lib/approval-settings";
import { mailConfiguration } from "@/lib/mail-settings";
import { mailRecords } from "@/lib/mail-queue";
import { ticketListPage } from "@/lib/ticket-list";

export const dynamic = "force-dynamic";

const groups: AdminNavGroup[] = [
  { label: "目录", items: [
    { id: "catalog", label: "工单目录" },
    { id: "categories", label: "分类管理" },
  ] },
  { label: "公共配置", items: [
    { id: "approvers", label: "审批账号" },
    { id: "mail", label: "邮件通知" },
    { id: "options", label: "公共下拉选项" },
  ] },
];

const sections = new Set(groups.flatMap(group => group.items.map(item => item.id)));

export default async function TicketSettingsPage({ searchParams }: { searchParams: Promise<{ section?: string; tab?: string; page?: string }> }) {
  if (!(await getAdmin())) redirect("/admin/login");
  const query = await searchParams;
  const requested = query.section === "mail-records" || query.section === "mail-sender" || query.section === "mail-recipients" || query.section === "mail-templates" ? "mail" : query.section;
  const section = requested && sections.has(requested) ? requested : "catalog";
  const page = Math.min(10_000, ticketListPage(query.page));
  const mailTab = query.section === "mail-records" || query.tab === "records" ? "records"
    : query.section === "mail-recipients" || query.tab === "recipients" ? "recipients"
    : query.section === "mail-templates" || query.tab === "templates" ? "templates"
    : "sender";
  const settings = section === "options" ? await ticketSettings() : null;
  return <Shell title="工单配置" subtitle="先选目录或公共配置，再处理当前这一项" admin>
    <AdminSectionLayout groups={groups} current={section} basePath="/admin/ticket-settings">
      {(section === "catalog" || section === "categories") && <TicketCatalogSettings key={section} view={section} initial={await adminTicketCatalog()}/>}
      {section === "approvers" && <ApprovalAccounts accounts={await approverAccounts()}/>}
      {section === "mail" && <MailSettingsPanel key={mailTab} shared initialShared={mailTab} config={await mailConfiguration()} records={<MailRecords page={page} labels={await ticketTypeLabels()} {...await mailRecords(page)}/>}/>}
      {section === "options" && settings && <TicketSettingsForm initialOptions={settings.options} initialVersion={settings.version}/>}
    </AdminSectionLayout>
  </Shell>;
}
