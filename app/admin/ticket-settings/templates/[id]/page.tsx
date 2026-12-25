import { notFound, redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { TicketTemplateEditor } from "@/components/ticket-template-editor";
import { getAdmin } from "@/lib/auth";
import { templateForAdmin } from "@/lib/ticket-catalog";
import { approverAccounts } from "@/lib/approval-settings";
import { mailConfiguration } from "@/lib/mail-settings";

export const dynamic = "force-dynamic";

export default async function TicketTemplatePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ step?: string }> }) {
  if (!(await getAdmin())) redirect("/admin/login");
  const { id } = await params;
  const requested = (await searchParams).step;
  const initialStep = requested === "fields" || requested === "rules" ? requested : "basic";
  const data = await templateForAdmin(id);
  if (!data) notFound();
  const mail = await mailConfiguration();
  return <Shell title="编辑工单模板" subtitle={data.template.name} admin>
    <TicketTemplateEditor template={data.template} categories={data.categories} accounts={await approverAccounts()} recipients={mail.recipients} bindings={mail.bindings} initialStep={initialStep}/>
  </Shell>;
}
