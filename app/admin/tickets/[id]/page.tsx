import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { TicketDecision } from "@/components/admin-actions";
import { getAdmin } from "@/lib/auth";
import { ticketDetail } from "@/lib/data";
import { formatDate } from "@/lib/format";
import { ticketTypeLabel, ticketTypes } from "@/lib/ticket-types";
import { ticketListFilter, ticketListPage, ticketListQuery } from "@/lib/ticket-list";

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
  const { ticket, items, applicants, images } = result;
  const hasItems = ticketTypes[ticket.ticket_type]?.hasItems;
  const opinion = ticket.ticket_type === "opinion-access";
  const details = ticket.details ?? {};
  const cluster = ticket.ticket_type.startsWith("cluster-");
  return <Shell title={ticketTypeLabel(ticket.ticket_type)} subtitle="查看申请内容，并在对应源系统完成处理" admin>
    <div className="toolbar" style={{ marginBottom: 17 }}><Link className="btn" href={"/admin/tickets" + ticketListQuery(ticketListFilter(query), ticketListPage(query.page))}>← 返回工单列表</Link></div>
    <div className="card"><div className="card-head"><h2>申请信息</h2><span className="tag warning">{ticket.status}</span></div><div className="card-body"><dl className="detail-list"><div><dt>申请人</dt><dd>{ticket.applicant_name}</dd></div><div><dt>工号</dt><dd>{ticket.employee_id}</dd></div><div><dt>提交时间</dt><dd>{formatDate(ticket.created_at)}</dd></div><div><dt>查询编号</dt><dd>{ticket.tracking_code}</dd></div></dl></div></div>
    {(details.project || details.category || details.account || details.approver) && <div className="card"><div className="card-head"><h2>工单详情</h2></div><div className="card-body"><dl className="detail-list">
      {details.project && <div><dt>所在项目</dt><dd>{details.project}</dd></div>}
      {details.category && <div><dt>问题类型</dt><dd>{details.category}</dd></div>}
      {details.account && <div><dt>集群账户名称</dt><dd>{details.account}</dd></div>}
      {details.approver && <div><dt>审批人（线下）</dt><dd>{details.approver}</dd></div>}
    </dl></div></div>}
    {details.applications && <div className="card"><div className="card-head"><h2>账号申请事项</h2><span className="muted">共 {details.applications.length} 项</span></div>
      <div className="table-wrap"><table><thead><tr><th>序号</th><th>姓名</th><th>项目</th><th>实际使用人</th></tr></thead><tbody>{details.applications.map((item, index) => <tr key={index}><td>{index + 1}</td><td>{item.name}</td><td>{item.project}</td><td>{item.actualUser}</td></tr>)}</tbody></table></div>
    </div>}
    {details.description && <div className="card"><div className="card-head"><h2>详细描述</h2></div><div className="card-body ticket-description-text">{details.description}</div></div>}
    {images.length > 0 && <div className="card"><div className="card-head"><h2>图片附件</h2><span className="muted">点击图片查看原图</span></div><div className="card-body ticket-image-list">
      {images.map(image => <a className="ticket-image" key={image.id} href={`/api/admin/tickets/${id}/images/${image.id}`} target="_blank" rel="noopener noreferrer"><img src={`/api/admin/tickets/${id}/images/${image.id}`} alt={image.filename}/><span title={image.filename}>{image.filename}</span></a>)}
    </div></div>}
    {applicants.length > 0 && <div className="card">
      <div className="card-head"><h2>申请人名单</h2><span className="muted">共 {applicants.length} 人</span></div>
      <div className="table-wrap"><table><thead><tr><th>序号</th><th>姓名</th><th>工号</th></tr></thead><tbody>
        {applicants.map(person => <tr key={person.position}><td>{person.position}</td><td>{person.applicant_name}</td><td>{person.employee_id}{person.position === 1 && <span className="usage-partial">用于查询</span>}</td></tr>)}
      </tbody></table></div>
    </div>}
    {hasItems && <div className="card"><div className="card-head"><h2>修改事项</h2><span className="muted">共 {items.length} 项</span></div><div className="table-wrap"><table><thead><tr><th>序号</th><th>账号</th><th>字段</th><th>目录</th><th>期望值</th><th>申请原因</th></tr></thead><tbody>{items.map((item) => <tr key={item.id}><td>{item.position}</td><td>{item.account}</td><td>{item.field}</td><td>{item.volume || "—"}</td><td>{item.requested_value}</td><td style={{ whiteSpace: "normal", minWidth: 180 }}>{item.reason}</td></tr>)}</tbody></table></div></div>}
    <div className="card"><div className="card-head"><h2>处理结果</h2></div><div className="card-body"><div className="notice warning">{opinion?"选择批准并设置次数后发放密钥。Excel 解析成功才扣次，预览和导入不重复扣次。":cluster ? "此处只记录处理情况；用户或存储数据将在下一次导入后更新。" : "请在 Polarion 中完成处理，再在这里记录结果。"}</div>{opinion&&ticket.access_key&&<p>密钥：<strong>{ticket.access_key}</strong> · 已使用 {ticket.used_uses} / {ticket.total_uses} 次</p>}<TicketDecision id={id} initialStatus={ticket.status} initialNote={ticket.admin_note} opinion={opinion} initialUses={ticket.total_uses??1}/></div></div>
  </Shell>;
}
