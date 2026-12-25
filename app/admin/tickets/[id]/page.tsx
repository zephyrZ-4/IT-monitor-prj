import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { TicketRequestContent } from "@/components/ticket-request-content";
import { ApprovalReassign } from "@/components/approval-actions";
import { TicketDecision } from "@/components/admin-actions";
import { getAdmin } from "@/lib/auth";
import { ticketDetail } from "@/lib/data";
import { formatDate } from "@/lib/format";
import { ticketTypeLabel } from "@/lib/ticket-types";
import { ticketTypeLabels } from "@/lib/ticket-catalog";
import { ticketListFilter, ticketListPage, ticketListQuery } from "@/lib/ticket-list";
import { approvalBlocksProcessing, approvalStates } from "@/lib/approval-types";
import { approverAccounts } from "@/lib/approval-settings";
import { approvalHistory } from "@/lib/ticket-approvals";

export const dynamic = "force-dynamic";

export default async function TicketPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!(await getAdmin())) redirect("/admin/login");
  const { id } = await params;
  const query = await searchParams;
  const result = await ticketDetail(id);
  if (!result) notFound();
  const { ticket } = result;
  const opinion = ticket.ticket_type === "opinion-access";
  const cluster = ticket.ticket_type.startsWith("cluster-");
  const approval = ticket.approval_state === "none" && ticket.ticket_type === "cluster-adjustment" && ticket.details?.approver ? "offline" : ticket.approval_state;
  const blocked = approvalBlocksProcessing(approval);
  const [history, approvers] = await Promise.all([
    ticket.approval_approver_id ? approvalHistory(id) : [],
    approval === "pending" ? approverAccounts() : [],
  ]);
  const actions = { assigned: "分配审批", reassigned: "改派审批", approved: "审批通过", rejected: "审批驳回" };
  return <Shell title={ticketTypeLabel(ticket.ticket_type, await ticketTypeLabels())} subtitle="查看申请内容，并在对应源系统完成处理" admin>
    <div className="toolbar" style={{ marginBottom: 17 }}><Link className="btn" href={"/admin/tickets" + ticketListQuery(ticketListFilter(query), ticketListPage(query.page))}>← 返回工单列表</Link></div>
    <div className="card"><div className="card-head"><h2>申请信息</h2><span className="tag warning">{blocked ? approvalStates[approval] : ticket.status}</span></div><div className="card-body"><dl className="detail-list"><div><dt>申请人</dt><dd>{ticket.applicant_name}</dd></div><div><dt>工号</dt><dd>{ticket.employee_id}</dd></div><div><dt>提交时间</dt><dd>{formatDate(ticket.created_at)}</dd></div><div><dt>查询编号</dt><dd>{ticket.tracking_code}</dd></div></dl></div></div>
    <TicketRequestContent result={result} imageBase={`/api/admin/tickets/${id}/images`}/>
    {approval !== "none" && <div className="card"><div className="card-head"><h2>审批情况</h2><span className="tag">{approvalStates[approval]}</span></div>
      <div className="card-body"><dl className="detail-list">
        <div><dt>审批人</dt><dd>{ticket.approval_name || ticket.details?.approver}</dd></div>
        {ticket.approval_decided_at && <div><dt>审批时间</dt><dd>{formatDate(ticket.approval_decided_at)}</dd></div>}
        {ticket.approval_note && <div><dt>审批意见</dt><dd className="ticket-description-text">{ticket.approval_note}</dd></div>}
      </dl>{approval === "pending" && <ApprovalReassign id={id} choices={approvers.filter(person => person.enabled && person.id !== ticket.approval_approver_id)}/>}</div>
      {history.length > 0 && <div className="table-wrap"><table><thead><tr><th>时间</th><th>操作</th><th>审批人</th><th>操作人</th></tr></thead>
        <tbody>{history.map(event => <tr key={event.id}><td>{formatDate(event.created_at)}</td><td>{actions[event.action]}</td><td>{event.approver_name}</td><td>{event.actor_name || "提单时分配"}</td></tr>)}</tbody>
      </table></div>}
    </div>}
    <div className="card"><div className="card-head"><h2>处理结果</h2></div><div className="card-body">{blocked
      ? <div className="notice">{approval === "pending" ? "在线审批通过后可处理。" : "该工单已被审批人驳回，处理流程已结束。"}</div>
      : <><div className="notice warning">{opinion ? "选择批准并设置次数后发放密钥。每个任务首次写入并核验成功扣一次。" : cluster ? "此处记录处理情况。用户或存储数据将在下一次导入后更新。" : "请在 Polarion 中完成处理，再在这里记录结果。"}</div>
        {opinion && ticket.access_key && <p>密钥：<strong>{ticket.access_key}</strong> · 已使用 {ticket.used_uses} / {ticket.total_uses} 次</p>}
        <TicketDecision id={id} initialStatus={ticket.status} initialNote={ticket.admin_note} opinion={opinion} initialUses={ticket.total_uses ?? 1}/></>}</div></div>
  </Shell>;
}
