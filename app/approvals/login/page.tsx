import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { AdminLogin } from "@/components/admin-login";
import { getApprover } from "@/lib/approver-auth";

export default async function ApproverLoginPage() {
  if (await getApprover()) redirect("/approvals");
  return <Shell title="审批人登录" subtitle="请使用管理员分配的审批账号"><AdminLogin approver/></Shell>;
}
