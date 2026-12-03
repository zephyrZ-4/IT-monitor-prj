import { Shell } from "@/components/shell";
import { TicketForm } from "@/components/ticket-form";
import { ServiceTicketForm } from "@/components/service-ticket-form";
import { dashboard } from "@/lib/data";
import { ticketSettings } from "@/lib/ticket-settings";
import { ticketTypes, type TicketType } from "@/lib/ticket-types";
import { publicApproval } from "@/lib/approval-settings";

export async function ServiceTicketPage({ type, initialAccount = "" }: { type: TicketType; initialAccount?: string }) {
  const [settings, cluster, approval] = await Promise.all([ticketSettings(), type.startsWith("cluster-") ? dashboard() : null, publicApproval(type)]);
  const projects = [...new Set(cluster?.users.map(user => user.department).filter(Boolean) ?? [])].sort((a, b) => a.localeCompare(b, "zh-CN"));
  return <Shell title={ticketTypes[type].label} subtitle={type.startsWith("cluster-") ? "集群工单" : "Polarion 工单"}>
    {cluster && !cluster.batch ? <div className="notice warning">管理员尚未导入用户数据，暂不能提交集群工单。</div>
      : ticketTypes[type].hasItems ? <TicketForm key={type + initialAccount} type={type} approval={approval} accounts={cluster?.users ?? []} initialAccount={initialAccount}/>
      : <ServiceTicketForm key={type + initialAccount} type={type} approval={approval}
          options={{ polarionProjects: settings.options.polarionProjects, polarionCategories: settings.options.polarionCategories }}
          projects={projects} accounts={cluster?.users.map(user => user.account) ?? []} initialAccount={initialAccount}/>}
  </Shell>;
}
