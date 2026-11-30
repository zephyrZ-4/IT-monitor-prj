import { Shell } from "@/components/shell";
import { TicketForm } from "@/components/ticket-form";
import { ServiceTicketForm } from "@/components/service-ticket-form";
import { dashboard } from "@/lib/data";
import { ticketSettings } from "@/lib/ticket-settings";
import { ticketTypes, type TicketType } from "@/lib/ticket-types";

export async function ServiceTicketPage({ type, initialAccount = "" }: { type: TicketType; initialAccount?: string }) {
  const [settings, cluster] = await Promise.all([ticketSettings(), type.startsWith("cluster-") ? dashboard() : null]);
  const projects = [...new Set(cluster?.users.map(user => user.department).filter(Boolean) ?? [])].sort((a, b) => a.localeCompare(b, "zh-CN"));
  return <Shell title={ticketTypes[type].label} subtitle={type.startsWith("cluster-") ? "集群工单" : "Polarion 工单"}>
    {cluster && !cluster.batch ? <div className="notice warning">管理员尚未导入用户数据，暂不能提交集群工单。</div>
      : type === "cluster-user-change" ? <TicketForm key={type + initialAccount} type={type} accounts={cluster?.users ?? []} initialAccount={initialAccount}/>
      : <ServiceTicketForm key={type + initialAccount} type={type} options={settings.options} projects={projects} accounts={cluster?.users.map(user => user.account) ?? []} initialAccount={initialAccount}/>}
  </Shell>;
}
