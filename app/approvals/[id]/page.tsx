import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { ApprovalDecision } from "@/components/approval-actions";
import { TicketRequestContent } from "@/components/ticket-request-content";
import { getApprover } from "@/lib/approver-auth";
import { approvalStates } from "@/lib/approval-types";
import { ticketDetail } from "@/lib/data";
import { formatDate } from "@/lib/format";
import { ticketTypeLabel } from "@/lib/ticket-types";
import { ticketTypeLabels } from "@/lib/ticket-catalog";

export default async function ApprovalDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const approver = await getApprover();
  if (!approver) redirect("/approvals/login");
  const { id } = await params;
  const result = await ticketDetail(id, approver.id);
  if (!result) notFound();
  const { ticket } = result;
  return <Shell title={ticketTypeLabel(ticket.ticket_type, await ticketTypeLabels())} subtitle="工单审批">
    <div className="toolbar" style={{ marginBottom: 17 }}><Link className="btn" href={ticket.approval_state === "pending" ? "/approvals" : "/approvals?view=history"}>← 返回我的审批</Link></div>
    <div className="card"><div className="card-head"><h2>申请信息</h2><span className="tag">{approvalStates[ticket.approval_state]}</span></div>
      <div className="card-body"><dl className="detail-list"><div><dt>申请人</dt><dd>{ticket.applicant_name}</dd></div><div><dt>工号</dt><dd>{ticket.employee_id}</dd></div><div><dt>提交时间</dt><dd>{formatDate(ticket.created_at)}</dd></div></dl></div>
    </div>
    <TicketRequestContent result={result} imageBase={`/api/approvals/${id}/images`}/>
    {ticket.approval_state === "pending" ? <ApprovalDecision id={id}/> : <div className="card">
      <div className="card-head"><h2>审批结果</h2></div><div className="card-body"><dl className="detail-list">
        <div><dt>审批时间</dt><dd>{ticket.approval_decided_at && formatDate(ticket.approval_decided_at)}</dd></div>
        <div><dt>审批意见</dt><dd className="ticket-description-text">{ticket.approval_note || "暂无"}</dd></div>
      </dl></div>
    </div>}
  </Shell>;
}
