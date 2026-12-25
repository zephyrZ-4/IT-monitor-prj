import Link from "next/link";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { MailSettingsPanel } from "@/components/mail-settings-panel";
import { MailRecords } from "@/components/mail-records";
import { getAdmin } from "@/lib/auth";
import { mailConfiguration } from "@/lib/mail-settings";
import { mailRecords } from "@/lib/mail-queue";
import { ticketListPage } from "@/lib/ticket-list";
import { adminTicketTypeOptions, ticketTypeLabels } from "@/lib/ticket-catalog";

export default async function MailPage({ searchParams }: { searchParams: Promise<{ section?: string; page?: string }> }) {
  if (!(await getAdmin())) redirect("/admin/login");
  const query = await searchParams;
  const history = query.section === "history";
  const page = Math.min(10_000, ticketListPage(query.page));
  return <Shell title="邮件通知" subtitle="按工单类型配置 OA 邮件提醒" admin>
    <nav className="toolbar ticket-mail-nav" aria-label="邮件通知管理">
      <Link href="/admin/mail" className={`btn ${history ? "" : "primary"}`} aria-current={history ? undefined : "page"}>通知配置</Link>
      <Link href="/admin/mail?section=history" className={`btn ${history ? "primary" : ""}`} aria-current={history ? "page" : undefined}>发送记录</Link>
    </nav>
    {history ? <MailRecords page={page} labels={await ticketTypeLabels()} {...await mailRecords(page)}/> : <MailSettingsPanel config={await mailConfiguration()} typeOptions={await adminTicketTypeOptions()}/>}
  </Shell>;
}
