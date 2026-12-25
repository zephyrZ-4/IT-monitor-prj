import Link from "next/link";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { ApproverLogout } from "@/components/approval-actions";
import { getApprover } from "@/lib/approver-auth";
import { approvalStates } from "@/lib/approval-types";
import { formatDate } from "@/lib/format";
import { assignedApprovals } from "@/lib/ticket-approvals";
import { ticketListPage } from "@/lib/ticket-list";
import { ticketTypeLabel } from "@/lib/ticket-types";
import { ticketTypeLabels } from "@/lib/ticket-catalog";

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ view?: string; page?: string }> }) {
  const approver = await getApprover();
  if (!approver) redirect("/approvals/login");
  const query = await searchParams;
  const pending = query.view !== "history";
  const { rows, page, pages } = await assignedApprovals(approver.id, pending, ticketListPage(query.page));
  const pageLink = (target: number) => `/approvals?view=${pending ? "pending" : "history"}&page=${target}`;
  const labels = await ticketTypeLabels();
  return <Shell title="我的审批" subtitle={`审批人 ${approver.name}`}>
    <div className="card"><div className="card-head"><div className="toolbar">
      <Link className={`btn${pending ? " primary" : ""}`} aria-current={pending ? "page" : undefined} href="/approvals">待审批</Link>
      <Link className={`btn${pending ? "" : " primary"}`} aria-current={!pending ? "page" : undefined} href="/approvals?view=history">已审批</Link>
    </div><ApproverLogout/></div>
    <div className="table-wrap"><table><thead><tr><th>提交时间</th><th>工单类型</th><th>申请人</th><th>审批状态</th><th>操作</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}><td>{formatDate(row.created_at)}</td><td>{ticketTypeLabel(row.ticket_type, labels)}</td><td>{row.applicant_name}</td>
        <td>{approvalStates[row.approval_state]}</td><td><Link className="link" href={`/approvals/${row.id}`}>{pending ? "查看并审批" : "查看结果"}</Link></td></tr>)}</tbody>
    </table>{rows.length === 0 && <div className="empty">{pending ? "暂无待审批工单" : "暂无已审批工单"}</div>}</div>
    {pages > 1 && <nav className="table-pagination" aria-label="审批列表分页"><span>第 {page} / {pages} 页</span><div className="toolbar">
      {page > 1 && <Link className="btn" href={pageLink(page - 1)}>上一页</Link>}
      {page < pages && <Link className="btn" href={pageLink(page + 1)}>下一页</Link>}
    </div></nav>}
    </div>
  </Shell>;
}
