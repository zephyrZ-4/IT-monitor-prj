"use client";

import Link from "next/link";
import { useState } from "react";
import type { adminTicketCatalog } from "@/lib/ticket-catalog";

type Catalog = Awaited<ReturnType<typeof adminTicketCatalog>>;

export function TicketCatalogSettings({ initial }: { initial: Catalog }) {
  const [data, setData] = useState(initial);
  const [label, setLabel] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [categoryId, setCategoryId] = useState(initial.categories[0]?.id ?? "cluster");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function submit(body: Record<string, unknown>, success: string) {
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/admin/ticket-catalog", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "操作失败");
      setData(result);
      setMessage(success);
      return result as Catalog & { createdId?: string };
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "操作失败");
      return null;
    } finally { setBusy(false); }
  }

  return <>
    {message && <div className="notice" role="status">{message}</div>}
    {error && <div className="notice error" role="alert">{error}</div>}
    <section className="card">
      <div className="card-head"><h2>分类管理</h2></div>
      <div className="card-body">
        <form className="toolbar" onSubmit={async event => { event.preventDefault(); if (await submit({ action: "saveCategory", label }, "分类已保存")) setLabel(""); }}>
          <input className="input" value={label} maxLength={40} placeholder="新分类名称" onChange={event => setLabel(event.target.value)} required/>
          <button className="btn primary" disabled={busy}>新增分类</button>
        </form>
        <div className="table-wrap"><table><thead><tr><th>分类</th><th>状态</th><th>操作</th></tr></thead>
          <tbody>{data.categories.map((category, index) => <tr key={category.id}>
            <td>{category.label}{category.builtin ? " · 内置" : ""}</td>
            <td>{category.enabled ? "启用" : "已停用"}</td>
            <td><div className="toolbar">
              <button className="btn" type="button" disabled={busy || index === 0} onClick={() => submit({ action: "moveCategory", id: category.id, direction: "up" }, "分类顺序已更新")}>上移</button>
              <button className="btn" type="button" disabled={busy || index === data.categories.length - 1} onClick={() => submit({ action: "moveCategory", id: category.id, direction: "down" }, "分类顺序已更新")}>下移</button>
              <button className="btn" type="button" disabled={busy} onClick={() => { const next = prompt("分类名称", category.label); if (next) void submit({ action: "saveCategory", id: category.id, label: next }, "分类已改名"); }}>改名</button>
              <button className="btn" type="button" disabled={busy} onClick={() => submit({ action: "setCategoryEnabled", id: category.id, enabled: !category.enabled }, category.enabled ? "分类已停用" : "分类已启用")}>{category.enabled ? "停用" : "启用"}</button>
            </div></td>
          </tr>)}</tbody>
        </table></div>
      </div>
    </section>
    <section className="card">
      <div className="card-head"><h2>工单模板</h2></div>
      <div className="card-body">
        <form className="toolbar" onSubmit={async event => {
          event.preventDefault();
          const result = await submit({ action: "createTemplate", name: templateName, categoryId }, "模板草稿已创建");
          if (result?.createdId) window.location.href = "/admin/ticket-settings/templates/" + result.createdId;
        }}>
          <input className="input" value={templateName} maxLength={40} placeholder="新工单名称" onChange={event => setTemplateName(event.target.value)} required/>
          <select className="select" value={categoryId} onChange={event => setCategoryId(event.target.value)}>{data.categories.map(category => <option key={category.id} value={category.id}>{category.label}</option>)}</select>
          <button className="btn primary" disabled={busy}>新建模板</button>
        </form>
        {data.categories.map(category => <div key={category.id} style={{ marginTop: 18 }}>
          <h3 className="section-title">{category.label}</h3>
          <div className="table-wrap"><table><thead><tr><th>工单</th><th>类型</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>
              {data.builtins.filter(item => item.category === category.id).map(item => <tr key={item.id}>
                <td>{item.label}</td><td>内置工单</td><td>专用表单</td>
                <td><div className="toolbar">
                  <Link className="link" href={"/admin/approvals?type=" + item.id}>审批</Link>
                  <Link className="link" href="/admin/submitter-rules">提单人</Link>
                  <Link className="link" href="/admin/mail">通知</Link>
                </div></td>
              </tr>)}
              {data.templates.filter(item => item.categoryId === category.id).map(item => <tr key={item.id}>
                <td>{item.name}</td><td>配置模板</td><td>{item.status === "published" ? "已发布" : item.status === "disabled" ? "已停用" : "草稿"}</td>
                <td><Link className="link" href={"/admin/ticket-settings/templates/" + item.id}>编辑</Link></td>
              </tr>)}
            </tbody>
          </table></div>
        </div>)}
      </div>
    </section>
  </>;
}
