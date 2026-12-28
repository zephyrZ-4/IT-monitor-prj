import Link from "next/link";
import { Shell } from "@/components/shell";
import { NavIcon } from "@/components/nav-icon";
import { resolveNavIcon } from "@/lib/nav-icons";
import { ticketMenuGroups, type TicketMenuGroup } from "@/lib/navigation";
import { publicTicketMenu } from "@/lib/ticket-catalog";

export const dynamic = "force-dynamic";

export default async function TicketTypeChooser() {
  let groups: TicketMenuGroup[] = ticketMenuGroups;
  try { groups = await publicTicketMenu(); } catch { /* 数据库不可用时沿用内置工单入口 */ }
  return <Shell title="提交工单" subtitle="选择要申请的工单类型">
    {groups.map(group => <section className="card" key={group.id}>
      <div className="card-head"><div className="card-head-title"><span className="card-head-icon"><NavIcon name={resolveNavIcon(group.icon, "", group.id)}/></span><h2>{group.label}</h2></div></div>
      <div className="card-body home-shortcuts">{group.links.map(link => <Link key={link.href} className="home-shortcut" href={link.href}><NavIcon name={resolveNavIcon(link.icon, link.href)}/>{link.label}</Link>)}</div>
    </section>)}
  </Shell>;
}
