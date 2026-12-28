import type { ticketDetail } from "@/lib/data";
import { ticketTypes } from "@/lib/ticket-types";

type TicketContent = NonNullable<Awaited<ReturnType<typeof ticketDetail>>>;

export function TicketRequestContent({ result, imageBase }: { result: TicketContent; imageBase: string }) {
  const { ticket, items, applicants, images } = result;
  const details = ticket.details ?? {};
  const hasItems = ticket.ticket_type in ticketTypes ? ticketTypes[ticket.ticket_type as keyof typeof ticketTypes].hasItems : false;
  const snapshot = result.snapshot;
  const formValues = ticket.form_values ?? {};
  return <>
    {snapshot && <div className="card"><div className="card-head"><h2>申请内容</h2><span className="muted">提交时模板版本 {ticket.template_version}</span></div><div className="card-body"><dl className="detail-list">
      {snapshot.fields.filter(field => field.type !== "images").map(field => <div key={field.id}><dt>{field.label}</dt><dd className="ticket-description-text">{formValues[field.id] || "—"}</dd></div>)}
    </dl></div></div>}
    {(details.project || details.category || details.account) && !snapshot && <div className="card"><div className="card-head"><h2>工单详情</h2></div><div className="card-body"><dl className="detail-list">
      {details.project && <div><dt>所在项目</dt><dd>{details.project}</dd></div>}
      {details.category && <div><dt>问题类型</dt><dd>{details.category}</dd></div>}
      {details.account && <div><dt>集群账户名称</dt><dd>{details.account}</dd></div>}
    </dl></div></div>}
    {details.applications && <div className="card"><div className="card-head"><h2>账号申请事项</h2><span className="muted">共 {details.applications.length} 项</span></div>
      <div className="table-wrap"><table><thead><tr><th>序号</th><th>姓名</th><th>项目</th><th>实际使用人</th><th>用途说明</th></tr></thead><tbody>{details.applications.map((item, index) => <tr key={index}><td>{index + 1}</td><td>{item.name}</td><td>{item.project}</td><td>{item.actualUser}</td><td style={{ whiteSpace: "normal", minWidth: 180 }}>{item.purpose || "—"}</td></tr>)}</tbody></table></div>
    </div>}
    {details.description && !snapshot && <div className="card"><div className="card-head"><h2>详细描述</h2></div><div className="card-body ticket-description-text">{details.description}</div></div>}
    {images.length > 0 && <div className="card"><div className="card-head"><h2>图片附件</h2><span className="muted">点击图片查看原图</span></div><div className="card-body ticket-image-list">
      {images.map(image => <a className="ticket-image" key={image.id} href={`${imageBase}/${image.id}`} target="_blank" rel="noopener noreferrer"><img src={`${imageBase}/${image.id}`} alt={image.filename}/><span title={image.filename}>{image.filename}</span></a>)}
    </div></div>}
    {applicants.length > 0 && <div className="card">
      <div className="card-head"><h2>申请人名单</h2><span className="muted">共 {applicants.length} 人</span></div>
      <div className="table-wrap"><table><thead><tr><th>序号</th><th>姓名</th><th>工号</th></tr></thead><tbody>
        {applicants.map(person => <tr key={person.position}><td>{person.position}</td><td>{person.applicant_name}</td><td>{person.employee_id}{person.position === 1 && <span className="usage-partial">用于查询</span>}</td></tr>)}
      </tbody></table></div>
    </div>}
    {hasItems && <div className="card"><div className="card-head"><h2>修改事项</h2><span className="muted">共 {items.length} 项</span></div><div className="table-wrap"><table><thead><tr><th>序号</th><th>账号</th><th>字段</th><th>目录</th><th>期望值</th><th>申请原因</th></tr></thead><tbody>{items.map((item) => <tr key={item.id}><td>{item.position}</td><td>{item.account}</td><td>{item.field}</td><td>{item.volume || "—"}</td><td>{item.requested_value}</td><td style={{ whiteSpace: "normal", minWidth: 180 }}>{item.reason}</td></tr>)}</tbody></table></div></div>}
  </>;
}
