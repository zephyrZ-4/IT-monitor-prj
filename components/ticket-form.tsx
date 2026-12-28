"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { UserView } from "@/lib/data";
import { formatBytes } from "@/lib/format";
import type { ApplicantInput, TicketField } from "@/lib/tickets";
import { MAX_POLARION_APPLICANTS, ticketTypes, type TicketType } from "@/lib/ticket-types";
import { TicketApprovalField } from "@/components/ticket-approval-field";
import { TicketSubmitBar, useTicketFormReady } from "@/components/ticket-submit-bar";
import type { PublicApproval } from "@/lib/approval-types";
import { postTicket, ticketFormIssue } from "@/lib/ticket-submit";

type Item = { account: string; field: TicketField; volume: "home" | "data" | ""; requestedValue: string; reason: string };
const newItem = (account = ""): Item => ({ account, field: "所属部门", volume: "", requestedValue: "", reason: "" });

function currentValue(user: UserView | undefined, item: Item): string {
  if (!user) return "请先选择用户账号";
  if (item.field === "限额") {
    if (!item.volume) return "请先选择 home 或 data 目录";
    return formatBytes(item.volume === "home" ? user.home_limit : user.data_limit, "GB");
  }
  const value = item.field === "所属部门" ? user.department : item.field === "状态" ? user.status : user.actual_user;
  return value || "未填写";
}

export function TicketForm({ type, approval, accounts = [], initialAccount = "" }: { type: TicketType; approval: PublicApproval; accounts?: UserView[]; initialAccount?: string }) {
  const hasItems = ticketTypes[type].hasItems;
  const isPolarion = type === "polarion-user";
  const unavailable = approval.mode !== "none" && !approval.options.length;
  const [applicantName, setApplicantName] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [additional, setAdditional] = useState<(ApplicantInput & { id: number })[]>([]);
  const nextApplicantId = useRef(1);
  const [items, setItems] = useState<Item[]>(() => hasItems ? [newItem(accounts.some((user) => user.account === initialAccount) ? initialAccount : "")] : []);
  const accountByName = new Map(accounts.map((user) => [user.account, user]));
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [trackingCode, setTrackingCode] = useState("");
  const ready = useTicketFormReady();

  function update(index: number, patch: Partial<Item>) {
    setItems((current) => current.map((item, position) => position === index ? { ...item, ...patch } : item));
  }

  function updateApplicant(id: number, patch: Partial<ApplicantInput>) {
    setAdditional(current => current.map(person => person.id === id ? { ...person, ...patch } : person));
  }

  function addApplicant() {
    const id = nextApplicantId.current++;
    setAdditional(current => current.length + 1 >= MAX_POLARION_APPLICANTS ? current : [...current, { id, applicantName: "", employeeId: "" }]);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || busy) return;
    const form = event.currentTarget;
    if (unavailable) { setError("当前没有可用审批人，请联系管理员。"); return; }
    const issue = ticketFormIssue(form);
    if (issue) { setError(issue.message); issue.field.focus(); return; }
    setBusy(true); setError("");
    const approver = new FormData(form).get("approvalCandidate");
    try {
      setTrackingCode(await postTicket({ headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        type, applicantName, employeeId, website,
        approval: { mode: approval.mode, value: approver ?? "" },
        items: hasItems ? items.map(item => ({ ...item, volume: item.field === "限额" ? item.volume : null })) : undefined,
        additionalApplicants: isPolarion ? additional.map(({ applicantName, employeeId }) => ({ applicantName, employeeId })) : undefined,
      }) }));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "提交失败"); }
    finally { setBusy(false); }
  }

  if (trackingCode) return <div className="card"><div className="card-body"><h2>工单提交成功</h2><p>已提交「{ticketTypes[type].label}」{isPolarion ? "，共 " + (additional.length + 1) + " 人" : ""}。请保存查询编号，之后可配合{isPolarion ? "第一位申请人的工号" : "工号"}查看处理状态。</p><div className="notice"><strong style={{ fontSize: 20, letterSpacing: 2 }}>{trackingCode}</strong></div><Link className="btn primary" href={"/tickets/lookup?type=" + type}>查询工单</Link></div></div>;
  return <form method="post" noValidate onSubmit={submit}><fieldset className="ticket-applicants" disabled={busy}>
    <div className="card ticket-applicant-block">
      <div className="card-head"><h2>{isPolarion ? "申请人名单" : "申请人信息"}</h2><span className="muted">{isPolarion ? "每单最多 " + MAX_POLARION_APPLICANTS + " 人 · 无需登录" : "无需登录"}</span></div>
      <div className="card-body">
        <div className="ticket-applicant-fields">
          <label className="field"><span>{isPolarion ? "第 1 位申请人姓名" : "申请人姓名"} *</span><input className="input" value={applicantName} onChange={event => setApplicantName(event.target.value)} maxLength={60} required/></label>
          <label className="field"><span>{isPolarion ? "第 1 位工号（用于查询）" : "工号"} *</span><input className="input" value={employeeId} onChange={event => setEmployeeId(event.target.value)} maxLength={60} required/></label>
        </div>
        {isPolarion && <>
          {additional.map(({ id, applicantName: name, employeeId: employee }, index) => <div className="ticket-applicant-row" key={id}>
            <span>第 {index + 2} 位申请人</span>
            <div className="ticket-applicant-fields">
              <label className="field"><span>姓名 *</span><input className="input" value={name} onChange={event => updateApplicant(id, { applicantName: event.target.value })} maxLength={60} required/></label>
              <label className="field"><span>工号 *</span><input className="input" value={employee} onChange={event => updateApplicant(id, { employeeId: event.target.value })} maxLength={60} required/></label>
            </div>
            <button className="btn danger" type="button" aria-label={`删除第 ${index + 2} 位申请人`} onClick={() => setAdditional(current => current.filter(person => person.id !== id))}>删除</button>
          </div>)}
          <div className="ticket-applicant-footer">
            <button className="btn" type="button" onClick={addApplicant} disabled={additional.length + 1 >= MAX_POLARION_APPLICANTS}>＋ 添加申请人</button>
            <span>多人共用一个查询编号，查询时使用首位申请人的工号。</span>
          </div>
        </>}
        <input style={{ display: "none" }} tabIndex={-1} autoComplete="off" value={website} onChange={event => setWebsite(event.target.value)} aria-hidden="true"/>
      </div>
    </div>
    <TicketApprovalField approval={approval}/>
    {hasItems && <div className="card"><div className="card-head"><h2>修改事项</h2><span className="muted">每单最多 10 项</span></div><div className="card-body"><div className="notice">管理员会在软件系统或存储系统手动处理。网站数据会在下一次导入后更新。</div>
      {items.map((item, index) => <div className="ticket-item" key={index}><div className="ticket-item-head"><span>事项 {index + 1}</span>{items.length > 1 && <button className="btn danger" type="button" onClick={() => setItems(items.filter((_, position) => position !== index))}>删除</button>}</div><div className="ticket-item-fields">
        <div className="field"><label>用户账号 *</label><select className="select" value={item.account} onChange={(event) => update(index, { account: event.target.value, requestedValue: "" })} required><option value="">请选择账号</option>{accounts.map((user) => <option key={user.account} value={user.account}>{user.account}</option>)}</select></div>
        <div className="field"><label>修改字段 *</label><select className="select" value={item.field} onChange={(event) => update(index, { field: event.target.value as TicketField, volume: "", requestedValue: "" })}><option>所属部门</option><option>状态</option><option>实际使用人</option>{type !== "cluster-user-change" && <option>限额</option>}</select></div>
        {item.field === "限额" && <div className="field"><label>目录 *</label><select className="select" value={item.volume} onChange={(event) => update(index, { volume: event.target.value as "home" | "data" })} required><option value="">请选择目录</option><option value="home">home</option><option value="data">data</option></select></div>}
        <div className="field"><label>当前值（最新导入）</label><output className="input current-value" aria-live="polite">{currentValue(accountByName.get(item.account), item)}</output></div>
        <div className="field"><label>期望修改为 *</label><input className="input" value={item.requestedValue} onChange={(event) => update(index, { requestedValue: event.target.value })} placeholder={item.field === "限额" ? "例如 2 TB 或 500 GB" : "请输入期望值"} maxLength={200} required/></div>
      </div><div className="field" style={{ marginTop: 15 }}><label>申请原因 *</label><textarea className="textarea" value={item.reason} onChange={(event) => update(index, { reason: event.target.value })} maxLength={1000} required/></div></div>)}
      <button className="btn" type="button" disabled={items.length >= 10} onClick={() => setItems(current => current.length >= 10 ? current : [...current, newItem()])}>＋ 添加事项</button>
    </div></div>}
    <TicketSubmitBar ready={ready} busy={busy} unavailable={unavailable} submitLabel={hasItems ? "提交工单" : "申请"} error={error}/>
  </fieldset></form>;
}
