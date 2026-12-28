"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatDate } from "@/lib/format";
import { intervalHours, overdueHours, type CollectionStatus } from "@/lib/svn/status";
import { Freshness } from "./controls";
import "./svn.css";

type Entry = { name: string; manager: string; employeeId: string; error: string; collected: string | null };
type Props = { entries: Entry[]; status: CollectionStatus; configured: boolean; initialNow: number };

export function SvnSettings({ entries, status, configured, initialNow }: Props) {
  const router = useRouter();
  const [search,setSearch] = useState("");
  const [unassigned,setUnassigned] = useState(false);
  const [selected,setSelected] = useState<string[]>([]);
  const [manager,setManager] = useState("");
  const [employeeId,setEmployeeId] = useState("");
  const [secret,setSecret] = useState("");
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState({message:"", error:false, key:false});
  const visible = entries.filter(r => (!unassigned || !r.manager) &&
    [r.name,r.manager,r.employeeId].some(v => v.toLowerCase().includes(search.trim().toLowerCase())));
  function choose(names: string[]) {
    setSelected(names);
    const existing = names.length === 1 && entries.find(r => r.name === names[0]);
    setManager(existing ? existing.manager : "");
    setEmployeeId(existing ? existing.employeeId : "");
  }
  async function save(action: "rotate" | "set" | "clear") {
    if (busy) return;
    if (action === "rotate" && (configured || secret) && !confirm("旧密钥会立即失效，需同步更新采集服务器的 config.json。确认更换？")) return;
    if (action === "clear" && !confirm("清除所选 " + selected.length + " 个仓库的负责人？")) return;
    if (action === "set" && selected.length > 1 && !confirm("将 " + selected.length + " 个仓库的负责人统一设为 " + manager + "（" + employeeId + "）？")) return;
    setBusy(true);
    try {
      const response = await fetch("/api/admin/svn", {method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify(action === "rotate" ? {action} : {action,names:selected,manager,employeeId})});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (action === "rotate") setSecret(result.secret);
      else choose([]);
      setNotice({message: action === "rotate" ? "新密钥仅本次显示，请及时保存到采集服务器。" : "已更新 " + result.count + " 个仓库。",
        error:false,key:action === "rotate"});
      router.refresh();
    } catch (e) {
      setNotice({message:e instanceof Error ? e.message : "请求失败",error:true,key:action === "rotate"});
    } finally { setBusy(false); }
  }
  const message = notice.message && <div role="status" className={"notice" + (notice.error ? " error" : "")}>{notice.message}</div>;
  return <div className="svn">
    <section className="card">
      <div className="card-head"><h2>数据采集</h2><Freshness status={status} initialNow={initialNow}/></div>
      <div className="card-body">
        <div className="notice">在 SVN 服务器上每 {intervalHours} 小时推送一次。超过 {overdueHours} 小时未成功采集时提示过期。平台不接收 SVN 密码。</div>
        <p>接收路径　<code>/api/svn/collect</code>　　签名密钥　{configured || secret ? "已配置" : "未配置"}</p>
        {status.lastAttempt && <p>最近推送　{formatDate(status.lastAttempt)}　成功 {status.accepted} 库，异常 {status.failed} 库</p>}
        {notice.key && message}
        <div className="toolbar">
          <button className="btn" disabled={busy} onClick={() => save("rotate")}>{configured || secret ? "更换采集密钥" : "生成采集密钥"}</button>
          {secret && <><input className="input" style={{flex:1}} readOnly value={secret} aria-label="采集密钥" onFocus={e=>e.target.select()}/>
            <button className="btn" onClick={()=>setSecret("")}>隐藏</button></>}
          <button className="btn" onClick={()=>router.refresh()}>刷新状态</button>
        </div>
      </div>
    </section>
    <section className="card">
      <div className="card-head"><h2>仓库负责人</h2><span>{entries.length} 个仓库 · {entries.filter(r=>!r.manager).length} 个未配置</span></div>
      <div className="card-body">
        {!notice.key && message}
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
          <td className={r.error ? "svn-warn" : "svn-green"}>{r.error || "正常"}</td>
          <td>{r.collected ? formatDate(r.collected) : "—"}</td>
          <td><button className="svn-text" onClick={()=>choose([r.name])}>{r.manager ? "编辑" : "设置"}</button></td>
        </tr>)}</tbody>
      </table></div> : <div className="empty">{entries.length ? "没有匹配的仓库" : "首次采集后自动列出仓库"}</div>}
    </section>
  </div>;
}
