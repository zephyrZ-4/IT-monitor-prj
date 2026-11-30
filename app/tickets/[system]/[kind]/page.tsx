import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { ticketMenuGroups } from "@/lib/navigation";

export default async function PendingTicketPage({ params }: { params: Promise<{ system: string; kind: string }> }) {
  const { system, kind } = await params;
  const group = ticketMenuGroups.find((entry) => entry.id === system);
  const item = group?.links.find((entry) => entry.pending && entry.href === `/tickets/${system}/${kind}`);
  if (!group || !item) notFound();

  return <Shell title={item.label} subtitle={`工单 / ${group.label}`}>
    <div className="card">
      <div className="card-head"><h2>{group.label} · {item.label}</h2></div>
      <div className="card-body"><p className="muted">工单表单待配置。</p></div>
    </div>
  </Shell>;
}
