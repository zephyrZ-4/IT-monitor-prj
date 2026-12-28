"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { SearchSelect } from "@/components/search-select";
import { TicketDescription } from "@/components/ticket-description";
import { TicketApprovalField } from "@/components/ticket-approval-field";
import { TicketSubmitBar, useTicketFormReady } from "@/components/ticket-submit-bar";
import type { PublicApproval } from "@/lib/approval-types";
import { postTicket, ticketFormIssue } from "@/lib/ticket-submit";
import { ticketTypes, ticketSupportsImages, type AccountApplication, type TicketType, type TicketOptions, type TicketDetails } from "@/lib/ticket-types";

export function ServiceTicketForm({ type, approval, options, projects, accounts, initialAccount = "" }: {
  type: TicketType; approval: PublicApproval; options: Pick<TicketOptions, "polarionProjects" | "polarionCategories">; projects: string[]; accounts: string[]; initialAccount?: string;
}) {
  const [applicantName, setApplicantName] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [website, setWebsite] = useState("");
  const [details, setDetails] = useState<TicketDetails>({ account: accounts.includes(initialAccount) ? initialAccount : "" });
  const [applications, setApplications] = useState<(AccountApplication & { id: number })[]>([{ id: 0, name: "", project: "", actualUser: "", purpose: "" }]);
  const nextId = useRef(1);
  const [images, setImages] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [trackingCode, setTrackingCode] = useState("");
  const ready = useTicketFormReady();
  const polarion = type.startsWith("polarion-");
  const accountApplication = type === "cluster-account";
  const withImages = ticketSupportsImages(type);
  const unavailable = approval.mode !== "none" && !approval.options.length;
  function update(patch: Partial<TicketDetails>) { setDetails(current => ({ ...current, ...patch })); }
  function updateApplication(id: number, patch: Partial<AccountApplication>) {
    setApplications(current => current.map(item => item.id === id ? { ...item, ...patch } : item));
  }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || busy) return;
    const current = event.currentTarget;
    if (unavailable) { setError("当前没有可用审批人，请联系管理员。"); return; }
    const issue = ticketFormIssue(current);
    if (issue) { setError(issue.message); issue.field.focus(); return; }
    setBusy(true); setError("");
    const approver = new FormData(current).get("approvalCandidate");
    try {
      const payload = { type, applicantName, employeeId, website, approval: { mode: approval.mode, value: approver ?? "" }, details: accountApplication ? { applications: applications.map(({ name, project, actualUser, purpose }) => ({ name, project, actualUser, purpose })) } : details };
      const form = new FormData();
      form.set("payload", JSON.stringify(payload));
      images.forEach(image => form.append("images", image));
      setTrackingCode(await postTicket({ body: form }));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "提交失败"); }
    finally { setBusy(false); }
  }

  if (trackingCode) return <div className="card"><div className="card-body"><h2>工单提交成功</h2><p>已提交「{ticketTypes[type].label}」。请保存查询编号，之后配合提单人工号查询处理状态。</p>
    <div className="notice"><strong className="tracking-code">{trackingCode}</strong></div><Link className="btn primary" href={"/tickets/lookup?type=" + type}>查询工单</Link></div></div>;
  return <form method="post" noValidate onSubmit={submit}><fieldset className="ticket-applicants" disabled={busy}>
    <div className="card ticket-applicant-block"><div className="card-head"><h2>{polarion ? "申请人信息" : "提单人信息"}</h2><span className="muted">无需登录</span></div>
      <div className="card-body ticket-applicant-fields">
        <label className="field"><span>{polarion ? "申请人姓名" : "提单人姓名"} *</span><input className="input" value={applicantName} onChange={event => setApplicantName(event.target.value)} maxLength={60} required/></label>
        <label className="field"><span>工号（用于查询） *</span><input className="input" value={employeeId} onChange={event => setEmployeeId(event.target.value)} maxLength={60} required/></label>
        {polarion && <SearchSelect label="所在项目" value={details.project ?? ""} options={options.polarionProjects} onChange={project => update({ project })}/>}
        {type === "polarion-work" && <SearchSelect label="问题类型" value={details.category ?? ""} options={options.polarionCategories} onChange={category => update({ category })}/>}
        {!polarion && !accountApplication && <SearchSelect label="集群账户名称" value={details.account ?? ""} options={accounts} onChange={account => update({ account })}/>}
      </div>
    </div>
    <TicketApprovalField approval={approval}/>
    {polarion && options.polarionProjects.length === 0 && <div className="notice warning">暂无可选项目，请联系管理员在“工单配置”中添加 Polarion 项目。</div>}
    {type === "polarion-work" && options.polarionCategories.length === 0 && <div className="notice warning">暂无可选问题类型，请联系管理员配置。</div>}
    {type === "polarion-password" && <div className="notice">每单为一个账号申请密码找回，管理员将在 Polarion 中处理。</div>}
    {accountApplication && <div className="card"><div className="card-head"><h2>账号申请事项</h2><span className="muted">每单最多 10 项</span></div><div className="card-body">
      {!projects.length && <div className="notice warning">当前导入数据中没有可选项目，请联系管理员。</div>}
      {applications.map((item, index) => <div className="ticket-item" key={item.id}>
        <div className="ticket-item-head"><span>事项 {index + 1}</span>{applications.length > 1 && <button className="btn danger" type="button" onClick={() => setApplications(current => current.filter(entry => entry.id !== item.id))}>删除</button>}</div>
        <div className="ticket-item-fields">
          <label className="field"><span>姓名 *</span><input className="input" value={item.name} onChange={event => updateApplication(item.id, { name: event.target.value })} maxLength={60} required/></label>
          <SearchSelect label="项目" value={item.project} options={projects} onChange={project => updateApplication(item.id, { project })}/>
          <label className="field"><span>实际使用人 *</span><input className="input" value={item.actualUser} onChange={event => updateApplication(item.id, { actualUser: event.target.value })} maxLength={200} required/></label>
        </div>
        <label className="field" style={{ marginTop: 15 }}><span>用途说明 *</span><textarea className="textarea" value={item.purpose} onChange={event => updateApplication(item.id, { purpose: event.target.value })} maxLength={1000} placeholder="请说明申请该账号的用途" required/></label>
      </div>)}
      <button className="btn" type="button" disabled={applications.length >= 10} onClick={() => { const id = nextId.current++; setApplications(current => current.length >= 10 ? current : [...current, { id, name: "", project: "", actualUser: "", purpose: "" }]); }}>＋ 添加事项</button>
    </div></div>}
    {withImages && <div className="card"><div className="card-head"><h2>{type === "cluster-adjustment" ? "资源调整内容" : "问题描述"}</h2><span className="muted">每单 1 项</span></div><div className="card-body">
      <TicketDescription description={details.description ?? ""} onDescriptionChange={description => update({ description })} images={images} onImagesChange={setImages}/>
    </div></div>}
    <input hidden tabIndex={-1} autoComplete="off" value={website} onChange={event => setWebsite(event.target.value)} aria-hidden="true"/>
    <TicketSubmitBar ready={ready} busy={busy} unavailable={unavailable} submitLabel="提交工单" error={error}/>
  </fieldset></form>;
}
