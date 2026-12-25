import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { SubmitterRulesForm } from "@/components/submitter-rules-form";
import { getAdmin } from "@/lib/auth";
import { listSubmitterRules } from "@/lib/submitter-rules";
import { adminTicketTypeOptions } from "@/lib/ticket-catalog";

export default async function SubmitterRulesPage() {
  if (!(await getAdmin())) redirect("/admin/login");
  const [rules, typeOptions] = await Promise.all([listSubmitterRules(), adminTicketTypeOptions()]);
  return <Shell title="提单人限制" subtitle="按工单类型设置可提单人员" admin>
    <SubmitterRulesForm rules={rules} typeOptions={typeOptions}/>
  </Shell>;
}
