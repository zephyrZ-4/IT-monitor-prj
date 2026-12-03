import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { ApprovalAccounts, ApprovalPolicyForm } from "@/components/approval-settings";
import { approvalPolicy, approverAccounts } from "@/lib/approval-settings";
import { getAdmin } from "@/lib/auth";
import { pool } from "@/lib/db";
import { isTicketType, ticketTypes } from "@/lib/ticket-types";

export default async function ApprovalSettingsPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  if (!(await getAdmin())) redirect("/admin/login");
  const query = (await searchParams).type;
  const type = isTicketType(query) && !ticketTypes[query].legacy ? query : "cluster-adjustment";
  const [policy, accounts] = await Promise.all([approvalPolicy(pool(), type), approverAccounts()]);
  return <Shell title="审批配置" admin>
    <ApprovalPolicyForm key={type} type={type} initialPolicy={policy} accounts={accounts}/>
    <ApprovalAccounts accounts={accounts}/>
  </Shell>;
}
