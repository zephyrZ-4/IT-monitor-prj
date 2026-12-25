import Link from "next/link";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { TicketSettingsForm } from "@/components/ticket-settings-form";
import { TicketCatalogSettings } from "@/components/ticket-catalog-settings";
import { getAdmin } from "@/lib/auth";
import { ticketSettings } from "@/lib/ticket-settings";
import { adminTicketCatalog } from "@/lib/ticket-catalog";

export const dynamic = "force-dynamic";

export default async function TicketSettingsPage() {
  if (!(await getAdmin())) redirect("/admin/login");
  const [settings, catalog] = await Promise.all([ticketSettings(), adminTicketCatalog()]);
  return <Shell title="工单配置" subtitle="维护分类、模板、内置工单规则和公共选项" admin>
    <TicketCatalogSettings initial={catalog}/>
    <section className="card"><div className="card-head"><h2>公共配置</h2></div><div className="card-body">
      <p className="muted">审批账号、提单人限制、邮件通知和公共下拉选项在这里进入。每张内置工单的规则也可从上方列表打开。</p>
      <div className="toolbar">
        <Link className="btn" href="/admin/approvals">审批配置</Link>
        <Link className="btn" href="/admin/submitter-rules">提单人限制</Link>
        <Link className="btn" href="/admin/mail">邮件通知</Link>
      </div>
    </div></section>
    <TicketSettingsForm initialOptions={settings.options} initialVersion={settings.version} key={settings.version}/>
  </Shell>;
}
