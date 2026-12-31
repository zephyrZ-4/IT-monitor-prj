import Link from "next/link";
import { NavIcon } from "@/components/nav-icon";
import { href, issueLabels, issues, owner, type UserRepo } from "@/lib/svn/views";
import type { Repo } from "@/lib/svn/store";

type Rank = { label: string; count: number; url: string };
function Ranking({ title, rows }: { title: string; rows: Rank[] }) {
  const top = rows.sort((a,b) => b.count - a.count).slice(0,5);
  return <section className="card svn-rank">
    <h2>{title}</h2>
    {top.length ? top.map(item =>
      <Link key={item.url} href={item.url} title={item.label} prefetch={false}>
        <span>{item.label}</span>
        <div><i style={{width: (item.count / (top[0].count || 1)) * 100 + "%"}}/></div>
        <strong>{item.count}</strong>
      </Link>) : <p className="muted">暂无数据</p>}
  </section>;
}

export function Overview({ repos, users, server }: { server: string; repos: Repo[]; users: Map<string, UserRepo[]> }) {
  const owners = new Map<string, Rank>();
  const totals = issueLabels.map(() => 0);
  let accounts = 0, groups = 0;
  for (const repo of repos) {
    accounts += repo.inventory?.accounts.length ?? 0;
    groups += repo.inventory?.groups.length ?? 0;
    issues(repo).forEach((value,i) => totals[i] += value);
    if (repo.employeeId) {
      const row = owners.get(repo.employeeId) ?? { label: owner(repo), count: 0, url: href("overview",{ server, q:repo.employeeId }) };
      row.count++;
      owners.set(repo.employeeId, row);
    }
  }
  const metrics = [
    ["仓库总数", repos.length, "folder"], ["去重用户名", users.size, "user"],
    ["仓库账号", accounts, "account"], ["用户组", groups, "team"], ["未配负责人", totals[3], "warning"],
  ] as const;
  return <>
    <div className="svn-metrics">
      {metrics.map(([label, value, icon], i) => <Link className="card" key={label}
        href={i === 1 ? href("user",{server}) : i === 4 ? href("overview",{server,filter:label}) : href("overview",{server}) + "#summary"}>
        <NavIcon name={icon}/><div>{label}<strong>{repos.length ? value : "—"}</strong></div>
      </Link>)}
    </div>
    <div className="svn-ranks">
      <Ranking title="仓库账号数排行" rows={repos.filter(r => r.inventory).map(r => ({
        label: server ? r.name : r.name + " · " + r.server.label, count: r.inventory!.accounts.length, url: href("repo",{server:String(r.server.id),repo:r.name}),
      }))}/>
      <Ranking title="用户关联仓库排行" rows={[...users].map(([label, rows]) => ({
        label, count: rows.length, url: href("user",{server,user:label}),
      }))}/>
      <Ranking title="负责人管理仓库数" rows={[...owners.values()]}/>
    </div>
    <div className="card svn-issues">
      <strong><NavIcon name="warning"/>异常提示</strong>
      {issueLabels.map((label,i) => <Link key={label} href={href("overview",{server,filter:label}) + "#summary"}>
        {label} <b>{repos.length ? totals[i] : "—"}</b>
      </Link>)}
    </div>
  </>;
}
