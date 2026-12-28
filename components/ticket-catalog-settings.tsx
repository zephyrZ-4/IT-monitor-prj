"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { IconPicker } from "@/components/icon-picker";
import { NavIcon } from "@/components/nav-icon";
import { resolveNavIcon, type NavIconName } from "@/lib/nav-icons";
import type { adminTicketCatalog } from "@/lib/ticket-catalog";

type Catalog = Awaited<ReturnType<typeof adminTicketCatalog>>;

export function TicketCatalogSettings({ initial, view }: { initial: Catalog; view: "catalog" | "categories" }) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [label, setLabel] = useState("");
  const [newCategoryIcon, setNewCategoryIcon] = useState<NavIconName>("folder");
  const [templateName, setTemplateName] = useState("");
  const [categoryId, setCategoryId] = useState(initial.categories[0]?.id ?? "cluster");
  const [editingId, setEditingId] = useState("");
  const [editingLabel, setEditingLabel] = useState("");
  const [editingIcon, setEditingIcon] = useState<NavIconName>("folder");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const selected = data.categories.find(item => item.id === categoryId) ?? data.categories[0];

  useEffect(() => { setMessage(""); setError(""); setEditingId(""); }, [view]);

  async function submit(body: Record<string, unknown>, success: string) {
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/admin/ticket-catalog", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "操作失败");
      setData(result);
      setMessage(success);
      router.refresh();
      return result as Catalog & { createdId?: string };
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "操作失败");
      return null;
    } finally { setBusy(false); }
  }

  if (view === "categories") return <section className="card ticket-settings-list">
    <div className="card-head"><div><h2>分类管理</h2><p className="muted">分类决定用户侧工单菜单的分组和顺序。新增或改名时可以点选图标。</p></div></div>
    {message && <div className="card-body"><div className="notice" role="status">{message}</div></div>}
    {error && <div className="card-body"><div className="notice error" role="alert">{error}</div></div>}
    <div className="card-body">
      <form className="icon-create-form" onSubmit={async event => { event.preventDefault(); if (await submit({ action: "saveCategory", label, icon: newCategoryIcon }, "分类已保存")) { setLabel(""); setNewCategoryIcon("folder"); } }}>
        <div className="form-fields">
          <label className="field"><span>新分类名称</span><input className="input" value={label} maxLength={40} placeholder="新分类名称" onChange={event => setLabel(event.target.value)} required/></label>
          <div className="field"><span>分类图标</span><IconPicker value={newCategoryIcon} onChange={setNewCategoryIcon} disabled={busy}/></div>
        </div>
        <div className="toolbar"><button className="btn primary" disabled={busy}>新增分类</button></div>
      </form>
    </div>
    <div className="table-wrap"><table><thead><tr><th>分类</th><th>状态</th><th>顺序</th><th>操作</th></tr></thead>
      <tbody>{data.categories.map((category, index) => <tr key={category.id}>
        <td>{editingId === category.id
          ? <div className="icon-edit-block">
              <input className="input" value={editingLabel} maxLength={40} onChange={event => setEditingLabel(event.target.value)}/>
              <IconPicker value={editingIcon} onChange={setEditingIcon} disabled={busy}/>
            </div>
          : <span className="catalog-icon"><NavIcon name={resolveNavIcon(category.icon, "", category.id)} />{category.label}{category.builtin ? " · 内置" : ""}</span>}</td>
        <td>{category.enabled ? "启用" : "已停用"}</td>
        <td><div className="toolbar">
          <button className="btn ticket-settings-move" type="button" disabled={busy || index === 0} onClick={() => submit({ action: "moveCategory", id: category.id, direction: "up" }, "分类顺序已更新")}>↑</button>
          <button className="btn ticket-settings-move" type="button" disabled={busy || index === data.categories.length - 1} onClick={() => submit({ action: "moveCategory", id: category.id, direction: "down" }, "分类顺序已更新")}>↓</button>
        </div></td>
        <td><div className="toolbar">
          {editingId === category.id ? <>
            <button className="btn primary" type="button" disabled={busy || !editingLabel.trim()} onClick={async () => { if (await submit({ action: "saveCategory", id: category.id, label: editingLabel, icon: editingIcon }, "分类已保存")) setEditingId(""); }}>保存</button>
            <button className="btn" type="button" onClick={() => setEditingId("")}>取消</button>
          </> : <button className="btn" type="button" disabled={busy} onClick={() => { setEditingId(category.id); setEditingLabel(category.label); setEditingIcon(resolveNavIcon(category.icon, "", category.id)); }}>改图标/名称</button>}
          <button className="btn" type="button" disabled={busy} onClick={() => submit({ action: "setCategoryEnabled", id: category.id, enabled: !category.enabled }, category.enabled ? "分类已停用" : "分类已启用")}>{category.enabled ? "停用" : "启用"}</button>
        </div></td>
      </tr>)}</tbody>
    </table></div>
  </section>;

  const builtins = data.builtins.filter(item => item.category === selected?.id);
  const templates = data.templates.filter(item => item.categoryId === selected?.id);
  return <section className="card ticket-settings-list">
    <div className="card-head"><div><h2>工单目录</h2><p className="muted">先选分类，再打开一张工单配置它的规则或模板。新建模板后，在模板的基本信息里选择侧栏图标。</p></div></div>
    {message && <div className="card-body"><div className="notice" role="status">{message}</div></div>}
    {error && <div className="card-body"><div className="notice error" role="alert">{error}</div></div>}
    <div className="card-body">
      <div className="toolbar" style={{ marginBottom: 16 }}>
        {data.categories.map(category => <button key={category.id} className={"btn" + (selected?.id === category.id ? " primary" : "")} type="button" onClick={() => { setCategoryId(category.id); setMessage(""); setError(""); }}><span className="catalog-icon"><NavIcon name={resolveNavIcon(category.icon, "", category.id)} />{category.label}{category.enabled ? "" : " · 停用"}</span></button>)}
      </div>
      <form onSubmit={async event => {
        event.preventDefault();
        const result = await submit({ action: "createTemplate", name: templateName, categoryId: selected?.id ?? categoryId, icon: "ticket" }, "模板草稿已创建");
        if (result?.createdId) window.location.href = "/admin/ticket-settings/templates/" + result.createdId;
      }}>
        <div className="form-fields"><label className="field"><span>新工单名称</span><input className="input" value={templateName} maxLength={40} placeholder="新工单名称" onChange={event => setTemplateName(event.target.value)} required/></label></div>
        <div className="toolbar"><button className="btn primary" disabled={busy || !selected}>新建模板</button></div>
      </form>
    </div>
    <div className="table-wrap"><table><thead><tr><th>工单</th><th>类型</th><th>状态</th><th>操作</th></tr></thead>
      <tbody>
        {builtins.map(item => <tr key={item.id}>
          <td><span className="catalog-icon"><NavIcon name={resolveNavIcon(item.icon, item.href)} />{item.label}</span></td><td>内置工单</td><td>专用表单</td>
          <td><Link className="link" href={"/admin/ticket-settings/rules/" + item.id}>配置规则</Link></td>
        </tr>)}
        {templates.map(item => <tr key={item.id}>
          <td><span className="catalog-icon"><NavIcon name={resolveNavIcon(item.icon, "/tickets/form/" + item.id)} />{item.name}</span></td><td>配置模板</td><td>{item.status === "published" ? "已发布" : item.status === "disabled" ? "已停用" : "草稿"}</td>
          <td><Link className="link" href={"/admin/ticket-settings/templates/" + item.id}>编辑模板</Link></td>
        </tr>)}
      </tbody>
    </table>{!builtins.length && !templates.length && <div className="empty">这个分类下还没有工单</div>}</div>
  </section>;
}
