import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { DynamicTicketForm } from "@/components/dynamic-ticket-form";
import { publicApproval } from "@/lib/approval-settings";
import { publishedTemplate } from "@/lib/ticket-catalog";
import { latestBatch } from "@/lib/data";
import { ticketSettings } from "@/lib/ticket-settings";
import { pool } from "@/lib/db";
import type { TemplateOptionSource } from "@/lib/ticket-template";

export const dynamic = "force-dynamic";

async function optionLists(): Promise<Record<TemplateOptionSource, string[]>> {
  const [settings, batch] = await Promise.all([ticketSettings(), latestBatch()]);
  const clusterProjects = batch
    ? [...new Set((await pool().query<{ department: string }>("SELECT DISTINCT department FROM user_snapshots WHERE batch_id=$1", [batch.id])).rows.map(row => row.department).filter(Boolean))].sort((a, b) => a.localeCompare(b, "zh-CN"))
    : [];
  return { manual: [], "cluster-projects": clusterProjects, "polarion-projects": settings.options.polarionProjects, "polarion-categories": settings.options.polarionCategories };
}

export default async function DynamicTicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const published = await publishedTemplate(id);
  if (!published) return <Shell title="提交工单" subtitle="该类型已停止接单"><div className="notice warning">该类型已停止接单。如需查询历史工单，请使用工单查询。</div></Shell>;
  const [approval, lists] = await Promise.all([publicApproval(id), optionLists()]);
  return <Shell title={published.snapshot.name} subtitle={published.category.label + "工单"}>
    <DynamicTicketForm type={id} name={published.snapshot.name} version={published.version} draft={published.snapshot} approval={approval} lists={lists}/>
  </Shell>;
}
