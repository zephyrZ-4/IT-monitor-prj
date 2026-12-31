"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatDate } from "@/lib/format";
import { intervalHours, overdueHours, overdue, type SvnServer } from "@/lib/svn/status";
import { Freshness } from "./controls";
import "./svn.css";

type Entry = { serverId: number; name: string; manager: string; employeeId: string; error: string; collected: string | null };
type Props = { entries: Entry[]; servers: SvnServer[]; initialNow: number };

async function post(input: Record<string, unknown>) {
  const response = await fetch("/api/admin/svn", {method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify(input)});
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

export function SvnSettings({ entries, servers, initialNow }: Props) {
  const router = useRouter();
  const [id,setId] = useState(servers[0].id);
  const current = servers.find(s=>s.id===id) ?? servers[0];
  const [mode,setMode] = useState<"edit" | "create" | null>(null);
  const [secret,setSecret] = useState("");
  const [saving,setSaving] = useState(false);
  const [refreshing,startRefresh] = useTransition();
  const busy = saving || refreshing;
  const [notice,setNotice] = useState({message:"", error:false});
  const {status,enabled,configured} = current;
  const path = "/api/svn/collect" + (current.id === 1 ? "" : "?server=" + current.id);
  const selected = entries.filter(r=>r.serverId===current.id);
  function select(next: number) {
    setId(next);
    setMode(null);
    setSecret("");
    setNotice({message:"",error:false});
  }
  function download() {
    const config = {root:"/share/SVN/svn_root/",endpoint:window.location.origin+path,secret};
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(config,null,2)],{type:"application/json"}));
    link.download = "config.json";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }
  async function save(action: "edit" | "create" | "enabled" | "rotate", form?: FormData) {
    if (busy) return;
    if (action === "rotate" && (configured || secret) && !confirm("更换后本台旧密钥立即失效，需要更新采集脚本配置。确认更换？")) return;
    if (action === "enabled" && enabled && !confirm("停用后暂停接收本台推送，前台隐藏其仓库。数据和负责人均会保留。确认停用？")) return;
    setSaving(true);
    try {
      const result = await post({action, server:current.id, enabled:!enabled, label:form?.get("label"), baseUrl:form?.get("baseUrl")});
      if (action === "rotate") setSecret(result.secret);
      else if (action === "create") select(result.id);
      else if (action === "enabled") setSecret("");
      setMode(null);
      setNotice({message:action === "rotate" ? "" : action === "create" ? "已添加，请生成采集密钥并下载配置。" :
        action === "edit" ? "地址和名称已保存，原采集密钥及负责人保持不变。" : enabled ? "已停用" : "已启用",error:false});
      startRefresh(()=>router.refresh());
    } catch(e) {
      setNotice({message:e instanceof Error ? e.message : "请求失败",error:true});
    } finally { setSaving(false); }
  }
  if (current.id !== id) return <div className="notice" role="status">
    正在更新服务器列表… <button className="svn-text" onClick={()=>router.refresh()}>刷新</button>
  </div>;
  return <div className="svn">
    <section className="card">
      <div className="card-head"><h2>SVN 服务器</h2>
        <div className="toolbar">
          <select className="select" aria-label="选择服务器" disabled={busy || !!mode} value={current.id} onChange={e=>select(Number(e.target.value))}>
            {servers.map(s=><option key={s.id} value={s.id}>{s.label}{s.enabled ? "" : "（停用）"}</option>)}
          </select>
          <button className="btn primary" disabled={busy || !!mode} onClick={()=>{select(current.id);setMode("create");}}>添加服务器</button>
        </div>
      </div>
      <div className="card-body">
        {notice.message && <div role="status" className={"notice"+(notice.error ? " error" : "")}>{notice.message}</div>}
        {mode ? <form className="svn-server-form" onSubmit={e=>{e.preventDefault();save(mode,new FormData(e.currentTarget));}}>
          <label className="field">服务器名称<input className="input" name="label" placeholder="例如 研发中心" required defaultValue={mode==="edit" ? current.label : ""}/></label>
          <label className="field">SVN 根地址<input className="input" name="baseUrl" placeholder="IP 或 svn://主机:端口/前缀" required defaultValue={mode==="edit" ? current.baseUrl : ""}/></label>
          <div className="toolbar">
            <button className="btn primary" disabled={busy}>{mode==="edit" ? "保存" : "确认添加"}</button>
            <button type="button" className="btn" disabled={busy} onClick={()=>{setMode(null);setNotice({message:"",error:false});}}>取消</button>
          </div>
          <span className="muted">填到仓库名的上一级，平台会自动拼接仓库名。迁移已有服务器时请编辑原记录。</span>
        </form> : <>
          <div className="toolbar svn-source">
            <strong>{current.baseUrl}</strong>
            <button className="svn-text" disabled={busy} onClick={()=>{setMode("edit");setNotice({message:"",error:false});}}>编辑</button>
            <button className="svn-text" disabled={busy} onClick={()=>save("enabled")}>{enabled ? "停用" : "启用"}</button>
            {enabled ? <Freshness servers={[current]} initialNow={initialNow}/> : <span className="svn-warn">已停用，数据已保留</span>}
          </div>
          {enabled && <>
            <p>接收路径　<code>{path}</code>　　密钥　{current.legacy && !secret ? "待更换" : configured || secret ? "已配置" : "未配置"}</p>
            {current.legacy && !secret && <div className="notice warning">本台仍使用旧版密钥，请点击「更换采集密钥」并更新采集机的 config.json。</div>}
            {status.lastAttempt && <p>最近推送　{formatDate(status.lastAttempt)}　成功 {status.accepted} 库，异常 {status.failed} 库</p>}
            <div className="toolbar">
              <button className="btn" disabled={busy} onClick={()=>save("rotate")}>{configured || secret ? "更换采集密钥" : "生成采集密钥"}</button>
              <button className="btn" disabled={busy} onClick={()=>router.refresh()}>刷新状态</button>
              <span className="muted">每 {intervalHours} 小时推送，超过 {overdueHours} 小时未成功采集时提示。</span>
            </div>
            {secret && <div className="notice svn-config">
              <div className="toolbar">
                <input className="input" readOnly value={secret} aria-label="采集密钥" onFocus={e=>e.target.select()}/>
                <button className="btn primary" onClick={download}>下载 config.json</button>
                <button className="btn" onClick={()=>setSecret("")}>隐藏</button>
              </div>
              密钥仅本次可见。配置使用当前平台地址，请确认采集机能访问 {window.location.origin}，并核对仓库目录 /share/SVN/svn_root/。
            </div>}
          </>}
        </>}
      </div>
    </section>
    {!mode && <Managers key={current.id} server={current} entries={selected} initialNow={initialNow}/>}
  </div>;
}

function Managers({ server, entries, initialNow }: { server:SvnServer; entries:Entry[]; initialNow:number }) {
  const router = useRouter();
  const [search,setSearch] = useState("");
  const [unassigned,setUnassigned] = useState(false);
  const [selected,setSelected] = useState<string[]>([]);
  const [manager,setManager] = useState("");
  const [employeeId,setEmployeeId] = useState("");

  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState({message:"", error:false});
  const visible = entries.filter(r => (!unassigned || !r.manager) &&
    [r.name,r.manager,r.employeeId].some(v => v.toLowerCase().includes(search.trim().toLowerCase())));
  function choose(names: string[]) {
    setSelected(names);
    const existing = names.length === 1 && entries.find(r => r.name === names[0]);
    setManager(existing ? existing.manager : "");
    setEmployeeId(existing ? existing.employeeId : "");
  }
  async function save(action: "set" | "clear") {
    if (busy) return;
    if (action === "clear" && !confirm("清除所选 " + selected.length + " 个仓库的负责人？")) return;
    if (action === "set" && selected.length > 1 && !confirm("将 " + selected.length + " 个仓库的负责人统一设为 " + manager + "（" + employeeId + "）？")) return;
    setBusy(true);
    try {
      const result = await post({action,server:server.id,names:selected,manager,employeeId});
      choose([]);
      setNotice({message:"已更新 " + result.count + " 个仓库。",error:false});
      router.refresh();
    } catch (e) {
      setNotice({message:e instanceof Error ? e.message : "请求失败",error:true});
    } finally { setBusy(false); }
  }
  const message = notice.message && <div role="status" className={"notice" + (notice.error ? " error" : "")}>{notice.message}</div>;
  return <section className="card">
      <div className="card-head"><h2>仓库负责人 · {server.label}</h2><span>{entries.length} 个仓库 · {entries.filter(r=>!r.manager).length} 个未配置</span></div>
      <div className="card-body">
        {message}
        <div className="toolbar">
          <input className="input" placeholder="仓库、姓名或工号" value={search} onChange={e=>{setSearch(e.target.value);choose([]);}}/>
          <label><input type="checkbox" checked={unassigned} onChange={e=>{setUnassigned(e.target.checked);choose([]);}}/> 只看未配置</label>
        </div>
        {!!selected.length && <form style={{marginTop:16}} onSubmit={e=>{e.preventDefault();save("set");}}>
          <div className="notice">已选 {selected.length} 个仓库　{selected.slice(0,3).join("、")}{selected.length > 3 && " …"}</div>
          <div className="toolbar">
            <input className="input" placeholder="负责人姓名" aria-label="负责人姓名" required value={manager} onChange={e=>setManager(e.target.value)}/>
            <input className="input" placeholder="工号" aria-label="工号" required value={employeeId} onChange={e=>setEmployeeId(e.target.value)}/>
            <button className="btn primary" disabled={busy}>保存负责人</button>
            <button className="btn danger" type="button" disabled={busy} onClick={()=>save("clear")}>清除负责人</button>
            <button className="btn" type="button" onClick={()=>choose([])}>取消</button>
          </div>
        </form>}
      </div>
      {visible.length ? <div className="table-wrap" style={{maxHeight:"55vh"}}><table>
        <thead><tr><th><input type="checkbox" aria-label="全选筛选结果" checked={visible.every(r=>selected.includes(r.name))}
          onChange={e=>choose(e.target.checked ? visible.map(r=>r.name) : [])}/></th>
          <th>仓库名称</th><th>负责人</th><th>工号</th><th>采集状态</th><th>最近成功</th><th>操作</th></tr></thead>
        <tbody>{visible.map(r=><tr key={r.name}>
          <td><input type="checkbox" aria-label={r.name} checked={selected.includes(r.name)}
            onChange={e=>choose(e.target.checked ? [...selected,r.name] : selected.filter(n=>n!==r.name))}/></td>
          <td>{r.name}</td><td>{r.manager || "未配置"}</td><td>{r.employeeId || "—"}</td>
          <td className={r.error || overdue(r.collected,initialNow) ? "svn-warn" : "svn-green"}>{r.error || (overdue(r.collected,initialNow) ? "已过期" : "正常")}</td>
          <td>{r.collected ? formatDate(r.collected) : "—"}</td>
          <td><button className="svn-text" onClick={()=>choose([r.name])}>{r.manager ? "编辑" : "设置"}</button></td>
        </tr>)}</tbody>
      </table></div> : <div className="empty">{entries.length ? "没有匹配的仓库" : "首次采集后自动列出仓库"}</div>}
    </section>;
}
