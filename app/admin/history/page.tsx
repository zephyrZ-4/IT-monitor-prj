import Link from 'next/link';
import {redirect} from 'next/navigation';
import {Shell} from '@/components/shell';
import {getAdmin} from '@/lib/auth';
import {processingHistory} from '@/lib/processing-history';
import {ticketTypeEntries,ticketTypeLabel,ticketStatuses} from '@/lib/ticket-types';
import {formatDate} from '@/lib/format';
export const dynamic='force-dynamic';
export default async function History({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 if(!(await getAdmin()))redirect('/admin/login');
 const data=await processingHistory(await searchParams),f=data.filters;
 const href=(page:number)=>'/admin/history?'+new URLSearchParams({type:f.type,status:f.status,sort:f.sort,order:f.order,page:String(page)});
 return <Shell title="处理历史记录" subtitle="查看每次工单处理的操作人、时间、状态和备注；时间为北京时间" admin>
  <div className="card"><div className="card-body"><form className="toolbar" method="get">
   <label className="field"><span>工单类型</span><select name="type" className="select" defaultValue={f.type}><option value="">全部类型</option>{ticketTypeEntries.map(([id,t])=><option key={id} value={id}>{t.label}</option>)}</select></label>
   <label className="field"><span>处理后状态</span><select name="status" className="select" defaultValue={f.status}><option value="">全部状态</option>{ticketStatuses.map(s=><option key={s}>{s}</option>)}</select></label>
   <label className="field"><span>排序字段</span><select name="sort" className="select" defaultValue={f.sort}><option value="time">处理时间</option><option value="type">工单类型</option><option value="applicant">申请人</option><option value="status">处理后状态</option></select></label>
   <label className="field"><span>顺序</span><select name="order" className="select" defaultValue={f.order}><option value="desc">降序</option><option value="asc">升序</option></select></label>
   <button className="btn primary">查询</button><Link className="btn" href="/admin/history">重置</Link>
  </form></div></div>
  <div className="notice">每次保存处理结果均独立留痕。标记为“升级前快照”的记录只代表升级时最后一次处理结果，不代表完整历史。</div>
  <div className="card"><div className="card-head"><h2>处理记录</h2><span>共 {data.total} 条</span></div><div className="table-wrap"><table><thead><tr><th>处理时间</th><th>工单类型 / 查询编号</th><th>申请人 / 工号</th><th>状态变化</th><th>处理人</th><th>处理备注</th><th>密钥总次数</th><th>操作</th></tr></thead><tbody>{data.rows.map(r=><tr key={r.id}><td>{formatDate(r.handled_at)}{r.legacy&&<><br/><span className="tag info">升级前快照</span></>}</td><td>{ticketTypeLabel(r.ticket_type)}<br/>{r.tracking_code}</td><td>{r.applicant_name}<br/>{r.employee_id}</td><td>{r.previous_status||'未记录'} → {r.status}</td><td>{r.username||'未记录'}</td><td className="history-note">{r.note||'—'}</td><td>{r.total_uses_after==null?'—':`${r.total_uses_before??'未发放'} → ${r.total_uses_after}`}</td><td><Link className="link" href={'/admin/tickets/'+r.ticket_id}>查看工单</Link></td></tr>)}</tbody></table>{!data.rows.length&&<p className="empty">没有符合条件的处理历史</p>}</div><div className="toolbar card-body">{f.page>0&&<Link className="btn" href={href(f.page-1)}>上一页</Link>}<span>第 {f.page+1} / {Math.max(1,Math.ceil(data.total/50))} 页</span>{(f.page+1)*50<data.total&&<Link className="btn" href={href(f.page+1)}>下一页</Link>}</div></div>
 </Shell>;
}
