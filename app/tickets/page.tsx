import Link from "next/link";
import { Shell } from "@/components/shell";
import { ticketMenuGroups } from "@/lib/navigation";

export const dynamic = "force-dynamic";

export default function TicketTypeChooser() {
  return <Shell title="提交工单" subtitle="选择要申请的工单类型">
    {ticketMenuGroups.map(group => <section className="card" key={group.id}>
      <div className="card-head"><h2>{group.label}</h2></div>
      <div className="card-body home-shortcuts">{group.links.map(link => <Link key={link.href} className="home-shortcut" href={link.href}>{link.label}</Link>)}</div>
    </section>)}
  </Shell>;
}
