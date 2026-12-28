"use client";

import { useState } from "react";
import { formatDate } from "@/lib/format";
import type { HomepageAdmin } from "@/lib/homepage";

const statusLabel = { draft: "草稿", published: "已发布", unpublished: "已下架" } as const;
export type HomepageSection = "announcements" | "docs" | "platforms" | "shortcuts";

export function HomepageSettings({ initial, section }: { initial: HomepageAdmin; section: HomepageSection }) {
  const [data, setData] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [editingAnnouncement, setEditingAnnouncement] = useState(false);
  const [announcementId, setAnnouncementId] = useState("");
  const [announcementTitle, setAnnouncementTitle] = useState("");
  const [announcementBody, setAnnouncementBody] = useState("");
  const [editingDoc, setEditingDoc] = useState(false);
  const [docId, setDocId] = useState("");
  const [docTitle, setDocTitle] = useState("");
  const [docUrl, setDocUrl] = useState("");
  const [docEnabled, setDocEnabled] = useState(true);
  const [editingPlatform, setEditingPlatform] = useState(false);
  const [platformId, setPlatformId] = useState("");
  const [platformTitle, setPlatformTitle] = useState("");
  const [platformUrl, setPlatformUrl] = useState("");
  const [platformEnabled, setPlatformEnabled] = useState(true);
  const [shortcuts, setShortcuts] = useState(initial.shortcuts);

  async function submit(body: Record<string, unknown>, success: string) {
    setBusy(true); setMessage(""); setError("");
    try {
      const response = await fetch("/api/admin/homepage", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "操作失败");
      setData(result);
      setShortcuts(result.shortcuts);
      setMessage(success);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败");
      return false;
    } finally { setBusy(false); }
  }

  function editAnnouncement(item: HomepageAdmin["announcements"][number]) {
    setEditingAnnouncement(true); setAnnouncementId(item.id); setAnnouncementTitle(item.title); setAnnouncementBody(item.body); setMessage(""); setError("");
  }
  function resetAnnouncement() { setEditingAnnouncement(false); setAnnouncementId(""); setAnnouncementTitle(""); setAnnouncementBody(""); setMessage(""); setError(""); }
  function editDoc(item: HomepageAdmin["docs"][number]) {
    setEditingDoc(true); setDocId(item.id); setDocTitle(item.title); setDocUrl(item.url); setDocEnabled(item.enabled); setMessage(""); setError("");
  }
  function resetDoc() { setEditingDoc(false); setDocId(""); setDocTitle(""); setDocUrl(""); setDocEnabled(true); setMessage(""); setError(""); }
  function editPlatform(item: HomepageAdmin["platforms"][number]) {
    setEditingPlatform(true); setPlatformId(item.id); setPlatformTitle(item.title); setPlatformUrl(item.url); setPlatformEnabled(item.enabled); setMessage(""); setError("");
  }
  function resetPlatform() { setEditingPlatform(false); setPlatformId(""); setPlatformTitle(""); setPlatformUrl(""); setPlatformEnabled(true); setMessage(""); setError(""); }
  function toggleShortcut(id: string) {
    setShortcuts(current => current.includes(id) ? current.filter(item => item !== id) : current.length >= 4 ? current : [...current, id]);
  }
  function moveShortcut(index: number, direction: number) {
    const next = index + direction;
    if (next < 0 || next >= shortcuts.length) return;
    const items = [...shortcuts];
    [items[index], items[next]] = [items[next], items[index]];
    setShortcuts(items);
  }

  return <section className="card ticket-settings-list">
    {message && <div className="card-body"><div className="notice" role="status">{message}</div></div>}
    {error && <div className="card-body"><div className="notice error" role="alert">{error}</div></div>}
    {section === "announcements" && <>
      <div className="card-head"><div><h2>平台公告</h2><p className="muted">首页只显示已发布公告。先保存草稿，再从列表发布。</p></div>
        {!editingAnnouncement && <button className="btn primary" type="button" disabled={busy} onClick={() => { setEditingAnnouncement(true); setAnnouncementId(""); setAnnouncementTitle(""); setAnnouncementBody(""); setMessage(""); setError(""); }}>新增公告</button>}
      </div>
      {editingAnnouncement && <div className="card-body ticket-settings-feedback">
        <form className="homepage-admin-form" onSubmit={async event => {
          event.preventDefault();
          if (await submit({ action: "saveAnnouncement", id: announcementId, title: announcementTitle, body: announcementBody }, announcementId ? "公告已保存" : "草稿已保存")) resetAnnouncement();
        }}>
          <div className="form-fields"><label className="field"><span>公告标题</span><input className="input" value={announcementTitle} maxLength={80} onChange={event => setAnnouncementTitle(event.target.value)} required/></label></div>
          <label className="field"><span>公告正文</span><textarea className="textarea" value={announcementBody} maxLength={5000} onChange={event => setAnnouncementBody(event.target.value)} required/></label>
          <div className="toolbar">
            <button className="btn primary" type="submit" disabled={busy}>{announcementId ? "保存公告" : "保存草稿"}</button>
            <button className="btn" type="button" onClick={resetAnnouncement}>取消</button>
          </div>
        </form>
      </div>}
      <div className="card-body">
        <div className="table-wrap"><table>
          <thead><tr><th>标题</th><th>状态</th><th>发布时间</th><th>操作</th></tr></thead>
          <tbody>{data.announcements.map(item => <tr key={item.id}>
            <td className="homepage-admin-title">{item.pinned ? "置顶 · " : ""}{item.title}</td>
            <td>{statusLabel[item.status]}</td>
            <td>{item.publishedAt ? formatDate(item.publishedAt) : "—"}</td>
            <td><div className="toolbar">
              <button className="btn" type="button" disabled={busy} onClick={() => editAnnouncement(item)}>编辑</button>
              {item.status !== "published" && <button className="btn" type="button" disabled={busy} onClick={() => submit({ action: "setAnnouncement", id: item.id, statusAction: "publish" }, "公告已发布")}>发布</button>}
              {item.status === "published" && <>
                <button className="btn" type="button" disabled={busy} onClick={() => submit({ action: "setAnnouncement", id: item.id, statusAction: item.pinned ? "unpin" : "pin" }, item.pinned ? "已取消置顶" : "公告已置顶")}>{item.pinned ? "取消置顶" : "置顶"}</button>
                <button className="btn" type="button" disabled={busy} onClick={() => submit({ action: "setAnnouncement", id: item.id, statusAction: "unpublish" }, "公告已下架")}>下架</button>
              </>}
            </div></td>
          </tr>)}</tbody>
        </table>{!data.announcements.length && <div className="empty">还没有公告</div>}</div>
      </div>
    </>}
    {section === "docs" && <>
      <div className="card-head"><div><h2>使用文档</h2><p className="muted">首页按这里的顺序显示已启用的 Docmost 链接。</p></div>
        {!editingDoc && <button className="btn primary" type="button" disabled={busy} onClick={() => { setEditingDoc(true); setDocId(""); setDocTitle(""); setDocUrl(""); setDocEnabled(true); setMessage(""); setError(""); }}>添加文档</button>}
      </div>
      {editingDoc && <div className="card-body ticket-settings-feedback">
        <form className="homepage-admin-form" onSubmit={async event => {
          event.preventDefault();
          if (await submit({ action: "saveDoc", id: docId, title: docTitle, url: docUrl, enabled: docEnabled }, docId ? "文档已保存" : "文档已添加")) resetDoc();
        }}>
          <div className="form-fields">
            <label className="field"><span>显示标题</span><input className="input" value={docTitle} maxLength={80} onChange={event => setDocTitle(event.target.value)} required/></label>
            <label className="field"><span>Docmost 分享链接</span><input className="input" value={docUrl} maxLength={2048} onChange={event => setDocUrl(event.target.value)} placeholder="http://docmost.example/share/..." required/></label>
          </div>
          <label className="settings-checkbox"><input type="checkbox" checked={docEnabled} onChange={event => setDocEnabled(event.target.checked)}/>在首页显示</label>
          <div className="toolbar">
            <button className="btn primary" type="submit" disabled={busy}>{docId ? "保存文档" : "添加文档"}</button>
            <button className="btn" type="button" onClick={resetDoc}>取消</button>
          </div>
        </form>
      </div>}
      <div className="table-wrap"><table>
        <thead><tr><th>标题</th><th>链接</th><th>状态</th><th>顺序</th><th>操作</th></tr></thead>
        <tbody>{data.docs.map((item, index) => <tr key={item.id}>
          <td className="homepage-admin-title">{item.title}</td>
          <td className="homepage-admin-url">{item.url}</td>
          <td>{item.enabled ? "显示" : "已停用"}</td>
          <td><div className="toolbar">
            <button className="btn ticket-settings-move" type="button" disabled={busy || index === 0} onClick={() => submit({ action: "moveDoc", id: item.id, direction: "up" }, "文档顺序已更新")}>↑</button>
            <button className="btn ticket-settings-move" type="button" disabled={busy || index === data.docs.length - 1} onClick={() => submit({ action: "moveDoc", id: item.id, direction: "down" }, "文档顺序已更新")}>↓</button>
          </div></td>
          <td><div className="toolbar">
            <button className="btn" type="button" disabled={busy} onClick={() => editDoc(item)}>编辑</button>
            <button className="btn" type="button" disabled={busy} onClick={() => submit({ action: "saveDoc", id: item.id, title: item.title, url: item.url, enabled: !item.enabled }, item.enabled ? "文档已停用" : "文档已启用")}>{item.enabled ? "停用" : "启用"}</button>
          </div></td>
        </tr>)}</tbody>
      </table>{!data.docs.length && <div className="empty">还没有文档链接</div>}</div>
    </>}
    {section === "platforms" && <>
      <div className="card-head"><div><h2>内部研发平台</h2><p className="muted">首页按这里的顺序显示已启用的研发平台入口，每条只需要名称和访问地址。</p></div>
        {!editingPlatform && <button className="btn primary" type="button" disabled={busy} onClick={() => { setEditingPlatform(true); setPlatformId(""); setPlatformTitle(""); setPlatformUrl(""); setPlatformEnabled(true); setMessage(""); setError(""); }}>添加平台</button>}
      </div>
      {editingPlatform && <div className="card-body ticket-settings-feedback">
        <form className="homepage-admin-form" onSubmit={async event => {
          event.preventDefault();
          if (await submit({ action: "savePlatform", id: platformId, title: platformTitle, url: platformUrl, enabled: platformEnabled }, platformId ? "平台已保存" : "平台已添加")) resetPlatform();
        }}>
          <div className="form-fields">
            <label className="field"><span>平台名称</span><input className="input" value={platformTitle} maxLength={80} onChange={event => setPlatformTitle(event.target.value)} required/></label>
            <label className="field"><span>访问地址</span><input className="input" value={platformUrl} maxLength={2048} onChange={event => setPlatformUrl(event.target.value)} placeholder="http://platform.example/" required/></label>
          </div>
          <label className="settings-checkbox"><input type="checkbox" checked={platformEnabled} onChange={event => setPlatformEnabled(event.target.checked)}/>在首页显示</label>
          <div className="toolbar">
            <button className="btn primary" type="submit" disabled={busy}>{platformId ? "保存平台" : "添加平台"}</button>
            <button className="btn" type="button" onClick={resetPlatform}>取消</button>
          </div>
        </form>
      </div>}
      <div className="table-wrap"><table>
        <thead><tr><th>平台名称</th><th>访问地址</th><th>状态</th><th>顺序</th><th>操作</th></tr></thead>
        <tbody>{data.platforms.map((item, index) => <tr key={item.id}>
          <td className="homepage-admin-title">{item.title}</td>
          <td className="homepage-admin-url">{item.url}</td>
          <td>{item.enabled ? "显示" : "已停用"}</td>
          <td><div className="toolbar">
            <button className="btn ticket-settings-move" type="button" disabled={busy || index === 0} onClick={() => submit({ action: "movePlatform", id: item.id, direction: "up" }, "平台顺序已更新")}>↑</button>
            <button className="btn ticket-settings-move" type="button" disabled={busy || index === data.platforms.length - 1} onClick={() => submit({ action: "movePlatform", id: item.id, direction: "down" }, "平台顺序已更新")}>↓</button>
          </div></td>
          <td><div className="toolbar">
            <button className="btn" type="button" disabled={busy} onClick={() => editPlatform(item)}>编辑</button>
            <button className="btn" type="button" disabled={busy} onClick={() => submit({ action: "savePlatform", id: item.id, title: item.title, url: item.url, enabled: !item.enabled }, item.enabled ? "平台已停用" : "平台已启用")}>{item.enabled ? "停用" : "启用"}</button>
          </div></td>
        </tr>)}</tbody>
      </table>{!data.platforms.length && <div className="empty">还没有内部研发平台</div>}</div>
    </>}
    {section === "shortcuts" && <>
      <div className="card-head"><div><h2>常用入口</h2><p className="muted">最多选择 4 个，按下方顺序显示在首页。</p></div></div>
      <div className="card-body">
        <div className="homepage-shortcut-picks">{data.catalog.map(item => <label key={item.id} className="settings-checkbox">
          <input type="checkbox" checked={shortcuts.includes(item.id)} disabled={busy || (!shortcuts.includes(item.id) && shortcuts.length >= 4)} onChange={() => toggleShortcut(item.id)}/>
          {item.label}
        </label>)}</div>
        <ol className="homepage-shortcut-order">{shortcuts.map((id, index) => {
          const item = data.catalog.find(entry => entry.id === id);
          return <li key={id}><span>{index + 1}. {item?.label ?? id}</span><div className="toolbar">
            <button className="btn" type="button" disabled={busy || index === 0} onClick={() => moveShortcut(index, -1)}>上移</button>
            <button className="btn" type="button" disabled={busy || index === shortcuts.length - 1} onClick={() => moveShortcut(index, 1)}>下移</button>
          </div></li>;
        })}</ol>
        <button className="btn primary" type="button" disabled={busy} onClick={() => submit({ action: "saveShortcuts", items: shortcuts }, "常用入口已保存")}>保存常用入口</button>
      </div>
    </>}
  </section>;
}
