import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { ApprovalAccounts, ApprovalPolicyForm } from "@/components/approval-settings";
import { approvalPolicy, approverAccounts } from "@/lib/approval-settings";
import { getAdmin } from "@/lib/auth";
import { pool } from "@/lib/db";
import { isConfigurableTicketType } from "@/lib/ticket-types";
import { adminTicketTypeOptions } from "@/lib/ticket-catalog";

export default async function ApprovalSettingsPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  if (!(await getAdmin())) redirect("/admin/login");
  const query = (await searchParams).type;
  const type = isConfigurableTicketType(query) ? query : "cluster-adjustment";
  const [policy, accounts, typeOptions] = await Promise.all([approvalPolicy(pool(), type), approverAccounts(), adminTicketTypeOptions()]);
  return <Shell title="审批配置" admin>
    <ApprovalPolicyForm key={type} type={type} initialPolicy={policy} accounts={accounts} typeOptions={typeOptions}/>
    <ApprovalAccounts accounts={accounts}/>
  </Shell>;
}
