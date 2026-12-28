"use client";

import { useState } from "react";
import { formatDate } from "@/lib/format";
import { approvalBlocksProcessing, approvalStates, type ApprovalState } from "@/lib/approval-types";
import { isTicketType, isTemplateId, ticketTypes, ticketCategoryEntries, ticketTypesForCategory, ticketTypeLabel } from "@/lib/ticket-types";
import type { lookupTicketTypes } from "@/lib/ticket-catalog";

type LookupCatalog = Awaited<ReturnType<typeof lookupTicketTypes>>;
type TicketResult = { ticket_type: string; status: string; created_at: string; updated_at: string; admin_note: string; approval_state: ApprovalState; approval_note: string; approval_decided_at?: string; access_key?: string; remaining?: number; total_uses?: number; key_expires_at?: string; key_state?: string };
type SummaryRow = { created_at: string; ticket_type: string; status: string };
type SubmittedQuery = { type: string; trackingCode: string; employeeId: string };

export function TicketLookup({ initialType, catalog }: { initialType: string; catalog?: LookupCatalog }) {
  const [type, setType] = useState(initialType);
  const types = catalog?.types ?? ticketCategoryEntries.flatMap(([category]) => ticketTypesForCategory(category).map(([id, entry]) => ({ id, label: entry.label, category, legacy: entry.legacy })));
  const categories = catalog?.categories ?? ticketCategoryEntries.map(([id, entry]) => ({ id, label: entry.label, icon: entry.icon, sort: 0, enabled: true, builtin: true }));
  const current = types.find(item => item.id === type);
  const category = current?.category ?? (isTicketType(type) ? ticketTypes[type].category : categories[0]?.id ?? "cluster");
  const availableTypes = types.filter(item => item.category === category);
  const labels = Object.fromEntries(types.map(item => [item.id, (categories.find(entry => entry.id === item.category)?.label ?? item.category) + " · " + item.label]));
  const [trackingCode, setTrackingCode] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [result, setResult] = useState<TicketResult | null>(null);
  const [rows, setRows] = useState<SummaryRow[] | null>(null);
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [submitted, setSubmitted] = useState<SubmittedQuery | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function clearResults() {
    setResult(null);
    setRows(null);
    setPage(1);
    setHasNext(false);
    setSubmitted(null);
    setError("");
  }

  async function load(query: SubmittedQuery, nextPage: number, fresh: boolean) {
    const employee = query.employeeId.trim();
    setBusy(true);
    setError("");
    if (fresh) clearResults();
    if (!employee) {
      setError("工号必填");
      setBusy(false);
      return;
    }
    try {
      const code = query.trackingCode.trim();
      const payload = code
        ? { type: query.type, trackingCode: code, employeeId: employee }
        : { type: query.type, employeeId: employee, page: nextPage };
      const response = await fetch("/api/tickets/lookup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "查询失败");
      if (code) {
        setRows(null);
        setHasNext(false);
        setResult(body);
      } else {
        setResult(null);
        setRows(Array.isArray(body.rows) ? body.rows : []);
        setPage(typeof body.page === "number" ? body.page : nextPage);
        setHasNext(body.hasNext === true);
      }
      setSubmitted({ type: query.type, trackingCode: code, employeeId: employee });
    } catch (cause) {
      if (fresh) {
        setResult(null);
        setRows(null);
      }
      setError(cause instanceof Error ? cause.message : "查询失败");
    } finally {
      setBusy(false);
    }
  }

  function search(event: React.FormEvent) {
    event.preventDefault();
    void load({ type, trackingCode, employeeId }, 1, true);
  }

  function turn(nextPage: number) {
    if (!submitted || busy || nextPage < 1) return;
    void load(submitted, nextPage, false);
  }

  return <>
    <div className="card">
      <div className="card-head"><h2>查询工单</h2></div>
      <div className="card-body"><form onSubmit={search}>
        <div className="form-fields">
          <label className="field"><span>工单大类</span><select className="select" name="category" value={category} disabled={busy} onChange={event => {
            const nextCategory = event.target.value;
            const nextType = types.find(item => item.category === nextCategory)?.id;
            if (nextType) setType(nextType);
            clearResults();
          }}>{categories.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}</select></label>
          <label className="field"><span>工单类型</span><select className="select" name="type" value={type} disabled={busy} onChange={event => {
            if (isTicketType(event.target.value) || isTemplateId(event.target.value)) { setType(event.target.value); clearResults(); }
          }}>{availableTypes.map(entry => <option key={entry.id} value={entry.id}>{entry.label}{entry.legacy ? "（历史）" : ""}</option>)}</select></label>
          <label className="field"><span>查询编号（选填）</span><input className="input" value={trackingCode} onChange={event => { setTrackingCode(event.target.value); clearResults(); }} placeholder="提交后获得的编号" maxLength={100} disabled={busy}/></label>
          <label className="field"><span>提单人 / 首位申请人工号</span><input className="input" value={employeeId} onChange={event => { setEmployeeId(event.target.value); clearResults(); }} placeholder="请输入工号" maxLength={60} disabled={busy} required/></label>
        </div>
        <div className="toolbar"><button className="btn primary" disabled={busy}>{busy ? "查询中…" : "查询"}</button></div>
      </form>{type === "polarion-user" && <p className="muted">多人申请请使用第一位申请人的工号查询。</p>}</div>
    </div>
    {error && <div className="notice error" role="alert">{error}</div>}
    {rows && <div className="card">
      <div className="card-head"><h2>近期工单</h2></div>
      <div className="table-wrap"><table>
        <thead><tr><th>提交时间</th><th>工单类型</th><th>处理状态</th></tr></thead>
        <tbody>{rows.map((row, index) => <tr key={`${row.created_at}-${index}`}>
          <td>{formatDate(row.created_at)}</td>
          <td>{ticketTypeLabel(row.ticket_type, labels)}</td>
          <td><span className={`tag ${["已驳回", "审批驳回"].includes(row.status) ? "danger" : ["待处理", "待审批"].includes(row.status) ? "warning" : ""}`}>{row.status}</span></td>
        </tr>)}</tbody>
      </table>{rows.length === 0 && <div className="empty">未找到符合条件的工单</div>}</div>
      {(rows.length > 0 || page > 1) && <nav className="table-pagination" aria-label="工单摘要分页">
        <span className="muted">第 {page} 页</span>
        <div className="toolbar">
          <button className="btn" type="button" disabled={busy || page <= 1} onClick={() => turn(page - 1)}>上一页</button>
          <button className="btn" type="button" disabled={busy || !hasNext} onClick={() => turn(page + 1)}>下一页</button>
        </div>
      </nav>}
    </div>}
    {result && <div className="card">
      <div className="card-head"><h2>处理结果 · {ticketTypeLabel(result.ticket_type, labels)}</h2><span className="tag">{result.status}</span></div>
      <div className="card-body"><dl className="detail-list">
        <div><dt>提交时间</dt><dd>{formatDate(result.created_at)}</dd></div>
        <div><dt>处理进度</dt><dd>{approvalBlocksProcessing(result.approval_state) ? "尚未进入处理" : result.status}</dd></div>
        {!approvalBlocksProcessing(result.approval_state) && <><div><dt>最近更新时间</dt><dd>{formatDate(result.updated_at)}</dd></div>
        <div><dt>管理员备注</dt><dd>{result.admin_note || "暂无"}</dd></div></>}
        {result.approval_state !== "none" && <div><dt>审批结果</dt><dd>{approvalStates[result.approval_state]}</dd></div>}
        {result.approval_decided_at && <div><dt>审批时间</dt><dd>{formatDate(result.approval_decided_at)}</dd></div>}
        {result.approval_note && <div><dt>审批意见</dt><dd className="ticket-description-text">{result.approval_note}</dd></div>}
        {result.access_key&&<><div><dt>意见填写密钥</dt><dd><strong style={{letterSpacing:3}}>{result.access_key}</strong></dd></div><div><dt>密钥状态</dt><dd>{result.key_state}</dd></div><div><dt>到期时间（北京）</dt><dd>{result.key_expires_at?formatDate(result.key_expires_at):"未记录"}</dd></div><div><dt>剩余次数</dt><dd>{result.remaining} / {result.total_uses}</dd></div></>}
      </dl><p className="muted">{result.ticket_type==="opinion-access"?"批准后可在 Polarion数据 → 意见填写中使用密钥。每个任务首次写入并核验成功扣一次。":isTicketType(result.ticket_type) && ticketTypes[result.ticket_type].hasItems ? "集群数据以管理员下一次导入的源系统文件为准。" : isTemplateId(result.ticket_type) ? "请留意工单状态和备注。" : "Polarion 账号由管理员处理，请留意工单状态和备注。"}</p></div>
    </div>}
  </>;
}
