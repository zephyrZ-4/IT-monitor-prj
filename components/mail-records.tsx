"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatDate } from "@/lib/format";
import type { MailRecord } from "@/lib/mail-queue";
import { mailEvents, mailStates } from "@/lib/mail-types";
import { ticketTypeLabel } from "@/lib/ticket-types";

export function MailRecords({ rows, page, hasNext, labels, pageHref = page => `/admin/ticket-settings?section=mail&tab=records&page=${page}` }: { rows: MailRecord[]; page: number; hasNext: boolean; labels?: Record<string, string>; pageHref?: (page: number) => string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function resend(row: MailRecord) {
    const confirmed = row.state === "uncertain";
    if (confirmed && !window.confirm("请先核对 OA 已发送记录。确认没有发出这封邮件后，再安排补发。")) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/admin/mail", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "retry", id: row.id, confirmed }) });
      if (!response.ok) throw new Error((await response.json()).error || "补发失败");
      setMessage("已加入发送队列。"); router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "补发失败"); }
    finally { setBusy(false); }
  }

  return <section className="card ticket-mail-records">
    <div className="card-head"><h2>发送记录</h2><button className="btn" type="button" onClick={() => router.refresh()}>刷新</button></div>
    {(error || message) && <div className="card-body ticket-settings-feedback">
      {error && <p role="alert" className="notice error">{error}</p>}
      {message && <p role="status" className="notice">{message}</p>}
    </div>}
    <div className="table-wrap"><table className="ticket-mail-table"><thead><tr><th>更新时间</th><th>工单</th><th>通知类型</th><th>收件人</th><th>状态</th><th>OA 邮件 ID / 说明</th><th>操作</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}>
        <td>{formatDate(row.updated_at)}</td>
        <td><Link className="link" href={`/admin/tickets/${row.ticket_id}`} title={row.subject}>{ticketTypeLabel(row.ticket_type, labels)}</Link></td>
        <td>{mailEvents[row.event]}</td><td>{row.recipient_name || "未指定"}</td>
        <td><span className={`tag ${row.state === "failed" ? "danger" : row.state === "uncertain" ? "warning" : row.state === "sent" ? "" : "info"}`}>{mailStates[row.state]}</span></td>
        <td className="ticket-mail-result">{row.oa_mail_id || row.error || "—"}</td>
        <td>{(row.state === "failed" || row.state === "uncertain") && <button className="btn" type="button" disabled={busy} onClick={() => resend(row)}>补发</button>}</td>
      </tr>)}</tbody></table>{!rows.length && <div className="empty">暂无工单邮件发送记录</div>}</div>
    {(page > 1 || hasNext) && <nav className="table-pagination" aria-label="发送记录分页"><span>第 {page} 页</span><div className="toolbar">
      {page > 1 && <Link className="btn" href={pageHref(page - 1)}>上一页</Link>}
      {hasNext && <Link className="btn" href={pageHref(page + 1)}>下一页</Link>}
    </div></nav>}
  </section>;
}
