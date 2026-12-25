import { notFound, redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { DynamicTicketForm } from "@/components/dynamic-ticket-form";
import { getAdmin } from "@/lib/auth";
import { templateForAdmin } from "@/lib/ticket-catalog";
import { approverAccounts } from "@/lib/approval-settings";
import { latestBatch } from "@/lib/data";
import { ticketSettings } from "@/lib/ticket-settings";
import { pool } from "@/lib/db";
import type { PublicApproval } from "@/lib/approval-types";
import type { TemplateDraft, TemplateOptionSource } from "@/lib/ticket-template";

export const dynamic = "force-dynamic";

async function optionLists(): Promise<Record<TemplateOptionSource, string[]>> {
  const [settings, batch] = await Promise.all([ticketSettings(), latestBatch()]);
  const clusterProjects = batch
    ? [...new Set((await pool().query<{ department: string }>("SELECT DISTINCT department FROM user_snapshots WHERE batch_id=$1", [batch.id])).rows.map(row => row.department).filter(Boolean))].sort((a, b) => a.localeCompare(b, "zh-CN"))
    : [];
  return { manual: [], "cluster-projects": clusterProjects, "polarion-projects": settings.options.polarionProjects, "polarion-categories": settings.options.polarionCategories };
}

async function previewApproval(draft: TemplateDraft): Promise<PublicApproval> {
  if (draft.approval.mode === "none") return { mode: "none", options: [] };
  if (draft.approval.mode === "offline") return { mode: "offline", options: draft.approval.offlineNames.map(name => ({ value: name, name })) };
  const accounts = await approverAccounts();
  return { mode: "online", options: accounts.filter(account => account.enabled && draft.approval.approverIds.includes(account.id)).map(account => ({ value: account.id, name: account.name })) };
}

export default async function TicketTemplatePreviewPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await getAdmin())) redirect("/admin/login");
  const { id } = await params;
  const data = await templateForAdmin(id);
  if (!data) notFound();
  return <Shell title="预览工单" subtitle={data.template.name} admin>
    <p className="notice">预览使用最近一次保存的草稿。如刚改过字段，请先保存草稿再预览。</p>
    <DynamicTicketForm type={id} name={data.template.name} version={data.template.publishedVersion ?? 1} draft={data.template.draft} approval={await previewApproval(data.template.draft)} lists={await optionLists()} preview/>
  </Shell>;
}
