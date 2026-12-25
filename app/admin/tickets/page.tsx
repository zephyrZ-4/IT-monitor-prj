import Link from "next/link";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { ExportPanel } from "@/components/export-panel";
import { TicketListFilters } from "@/components/ticket-list-filters";
import { getAdmin } from "@/lib/auth";
import { tickets } from "@/lib/data";
import { formatDate } from "@/lib/format";
import { ticketTypeLabel } from "@/lib/ticket-types";
import { lookupTicketTypes, ticketTypeLabels } from "@/lib/ticket-catalog";
import { ticketListFilter, ticketListPage, ticketListQuery } from "@/lib/ticket-list";

export const dynamic = "force-dynamic";

export default async function TicketsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!(await getAdmin())) redirect("/admin/login");
  const query = await searchParams;
  const filter = ticketListFilter(query);
  const { type } = filter;
  const { rows, total, page, pages } = await tickets(filter, ticketListPage(query.page));
  const labels = await ticketTypeLabels();
  const catalog = await lookupTicketTypes();
  const filterQuery = ticketListQuery(filter);
  const pageQuery = ticketListQuery(filter, page);
  const showItems = type !== "polarion-user";
  const showApplicants = !type || type === "polarion-user";
  return <Shell title="工单处理" admin>
    <div className="toolbar" style={{ marginBottom: 16 }}>
      <Link className={"btn" + (!filter.status ? " primary" : "")} href="/admin/tickets">全部工单</Link>
      <Link className={"btn" + (filter.status === "待审批" ? " primary" : "")} href={"/admin/tickets?status=" + encodeURIComponent("待审批")}>待审批</Link>
      <Link className={"btn" + (filter.status === "待处理" ? " primary" : "")} href={"/admin/tickets?status=" + encodeURIComponent("待处理")}>待处理</Link>
    </div>
    <TicketListFilters key={"filters:" + filterQuery} initialFilter={filter} catalog={catalog}/>
    <ExportPanel key={"export:" + filterQuery} view="tickets" query={filter}/>
    <div className="card">
      <div className="card-head"><h2>{type ? ticketTypeLabel(type, labels) : "工单列表"}</h2><span className="muted">共 {total} 条</span></div>
      <div className="table-wrap"><table><thead><tr><th>提交时间</th><th>工单类型</th><th>{type === "polarion-user" ? "首位申请人" : "申请人"}</th><th>工号</th>{showItems && <th>事项数</th>}{showApplicants && <th>申请人数</th>}<th>状态</th><th>操作</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}>
          <td>{formatDate(row.created_at)}</td><td>{ticketTypeLabel(row.ticket_type, labels)}</td><td>{row.applicant_name}</td><td>{row.employee_id}</td>
          {showItems && <td>{row.ticket_type !== "polarion-user" ? row.item_count : "—"}</td>}
          {showApplicants && <td>{row.applicant_count ?? "—"}</td>}
          <td><span className={`tag ${["已驳回", "审批驳回"].includes(row.display_status) ? "danger" : ["待处理", "待审批"].includes(row.display_status) ? "warning" : ""}`}>{row.display_status}</span></td>
          <td><Link className="link" href={`/admin/tickets/${row.id}${pageQuery}`}>查看处理</Link></td>
        </tr>)}</tbody>
      </table>{rows.length === 0 && <div className="empty">没有符合当前筛选条件的工单</div>}</div>
      {pages > 1 && <nav className="table-pagination" aria-label="工单列表分页">
        <span className="muted">第 {page} / {pages} 页</span>
        <div className="toolbar">
          {page > 1 ? <Link className="btn" href={"/admin/tickets" + ticketListQuery(filter, page - 1)}>上一页</Link> : <button className="btn" disabled>上一页</button>}
          {page < pages ? <Link className="btn" href={"/admin/tickets" + ticketListQuery(filter, page + 1)}>下一页</Link> : <button className="btn" disabled>下一页</button>}
        </div>
      </nav>}
    </div>
  </Shell>;
}
