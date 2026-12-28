"use client";

import Link from "next/link";
import { useState } from "react";
import { TicketApprovalField } from "@/components/ticket-approval-field";
import { TicketImageUpload } from "@/components/ticket-description";
import { TicketSubmitBar, useTicketFormReady } from "@/components/ticket-submit-bar";
import type { PublicApproval } from "@/lib/approval-types";
import { postTicket, ticketFormIssue } from "@/lib/ticket-submit";
import type { TemplateDraft, TemplateOptionSource } from "@/lib/ticket-template";

export function DynamicTicketForm({ type, name, version, draft, approval, lists, preview = false }: {
  type: string; name: string; version: number; draft: TemplateDraft; approval: PublicApproval;
  lists: Record<TemplateOptionSource, string[]>; preview?: boolean;
}) {
  const [applicantName, setApplicantName] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [website, setWebsite] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [images, setImages] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [trackingCode, setTrackingCode] = useState("");
  const ready = useTicketFormReady();
  const unavailable = approval.mode !== "none" && !approval.options.length;
  const imageField = draft.fields.find(field => field.type === "images");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (preview || !ready || busy) return;
    const current = event.currentTarget;
    if (unavailable) { setError("当前没有可用审批人，请联系管理员。"); return; }
    const issue = ticketFormIssue(current);
    if (issue) { setError(issue.message); issue.field.focus(); return; }
    if (imageField?.required && !images.length) { setError("请上传图片附件"); return; }
    setBusy(true); setError("");
    const approver = new FormData(current).get("approvalCandidate");
    try {
      const payload = { type, applicantName, employeeId, website, templateVersion: version, formValues: values, approval: { mode: approval.mode, value: approver ?? "" } };
      const form = new FormData();
      form.set("payload", JSON.stringify(payload));
      images.forEach(image => form.append("images", image));
      setTrackingCode(await postTicket({ body: form }));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "提交失败"); }
    finally { setBusy(false); }
  }

  if (trackingCode) return <div className="card"><div className="card-body"><h2>工单提交成功</h2><p>已提交「{name}」。请保存查询编号，之后配合提单人工号查询处理状态。</p>
    <div className="notice"><strong className="tracking-code">{trackingCode}</strong></div><Link className="btn primary" href={"/tickets/lookup?type=" + type}>查询工单</Link></div></div>;

  return <form method="post" noValidate onSubmit={submit}><fieldset className="ticket-applicants" disabled={busy || preview}>
    {preview && <div className="notice">预览采用用户表单样式和校验规则，不会产生工单。</div>}
    <div className="card ticket-applicant-block"><div className="card-head"><h2>提单人信息</h2><span className="muted">无需登录</span></div>
      <div className="card-body ticket-applicant-fields">
        <label className="field"><span>提单人姓名 *</span><input className="input" value={applicantName} onChange={event => setApplicantName(event.target.value)} maxLength={60} required/></label>
        <label className="field"><span>工号（用于查询） *</span><input className="input" value={employeeId} onChange={event => setEmployeeId(event.target.value)} maxLength={60} required/></label>
      </div>
    </div>
    <TicketApprovalField approval={approval}/>
    <div className="card"><div className="card-head"><h2>申请内容</h2></div><div className="card-body ticket-form-fields">
      {draft.fields.map(field => {
        if (field.type === "images") return <div key={field.id} className="ticket-image-upload"><TicketImageUpload images={images} onImagesChange={setImages} label={field.label} required={field.required}/></div>;
        const options = field.optionSource === "manual" ? field.options : lists[field.optionSource];
        return <label className={"field" + (field.type === "textarea" ? " ticket-form-span" : "")} key={field.id}><span>{field.label}{field.required ? " *" : ""}</span>
          {field.type === "textarea" ? <textarea className="textarea" value={values[field.id] ?? ""} maxLength={10000} required={field.required} onChange={event => setValues(current => ({ ...current, [field.id]: event.target.value }))}/>
            : field.type === "select" ? <select className="select" value={values[field.id] ?? ""} required={field.required} onChange={event => setValues(current => ({ ...current, [field.id]: event.target.value }))}><option value="">请选择</option>{options.map(option => <option key={option} value={option}>{option}</option>)}</select>
            : <input className="input" value={values[field.id] ?? ""} maxLength={200} required={field.required} onChange={event => setValues(current => ({ ...current, [field.id]: event.target.value }))}/>}
        </label>;
      })}
    </div></div>
    <input hidden tabIndex={-1} autoComplete="off" value={website} onChange={event => setWebsite(event.target.value)} aria-hidden="true"/>
    {!preview && <TicketSubmitBar ready={ready} busy={busy} unavailable={unavailable} submitLabel="提交工单" error={error}/>}
  </fieldset></form>;
}
