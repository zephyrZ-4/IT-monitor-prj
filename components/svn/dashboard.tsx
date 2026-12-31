import Link from "next/link";
import { Shell } from "@/components/shell";
import { NavIcon } from "@/components/nav-icon";
import { rights, type Account, type Inventory } from "@/lib/svn/permissions";
import { loadSvn, type Repo } from "@/lib/svn/store";
import { overdue } from "@/lib/svn/status";
import { buildView, collected, countLevels, href, issueLabels, levelOptions, owner, pathIndex,
  queryOf, repoUrl, titles, type Params, type Query, type View } from "@/lib/svn/views";
import { CopyUrl, Freshness, ServerSelect, Switcher } from "./controls";
import { Overview } from "./overview";
import { Filters, Grid } from "./table";
import "./svn.css";

function Distribution({ accounts, user = false }: { accounts: Account[]; user?: boolean }) {
  const counts = countLevels(accounts);
  const names = ["含写权限", "仅只读", "无访问权限"];
  return <section className="card svn-distribution">
    <h2>{user ? "关联仓库" : "账号权限分布"} <strong>{accounts.length}</strong> {user ? "个仓库" : "个账号"}</h2>
    <div>{counts.map((n,i) => <i key={i} style={{width: 100*n/(accounts.length || 1) + "%"}}/>)}</div>
    <p>{counts.map((n,i) => <span key={i}><i/>{names[i]} <b>{n}</b></span>)}</p>
  </section>;
}

function RepoInfo({ repo }: { repo: Repo }) {
  return <>
    {repo.error && <div className="notice warning">{repo.error}。{overdue(repo.collected) && "该库超过 24 小时未采集。"}{repo.inventory ? "当前显示上次成功采集的数据，采集时间 " + collected(repo) : "暂无可用数据"}</div>}
    <div className="svn-profile">
      <section className="card">
        <h2>{repo.name}　<span className="muted">{repo.server.label}</span></h2>
        <p>仓库地址　{repoUrl(repo)} <CopyUrl url={repoUrl(repo)}/></p>
        <div className="toolbar"><span>负责人　{owner(repo)}</span>
          {repo.inventory && <><span>用户组　{repo.inventory.groups.length} 组</span>
            <span>匿名根目录　{rights[repo.inventory.paths[0].anonymous.right]}</span></>}
        </div>
      </section>
      {repo.inventory && <Distribution accounts={repo.inventory.accounts}/>}
    </div>
  </>;
}

function PathTree({ data, repo, selected }: { data: Inventory; repo: Repo; selected: string }) {
  const paths = new Set<string>(["/"]);
  for (const {path} of data.paths) {
    let current = "";
    for (const segment of path.split("/").filter(Boolean)) {
      current += "/" + segment;
      paths.add(current);
    }
  }
  const authorized = new Set(data.paths.map(p => p.path));
  return <nav className="svn-tree" aria-label="权限路径"><h2>权限路径</h2>
    {[...paths].sort((a,b) => {
      const x = a.split("/"), y = b.split("/");
      for (let i=1; i<Math.min(x.length,y.length); i++) {
        if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
      }
      return x.length - y.length;
    }).map(path => {
      const indent = 12 + (path === "/" ? 0 : path.split("/").length-1) * 15;
      const label = <><NavIcon name="folder"/>{path.split("/").pop() || "/"}</>;
      return authorized.has(path)
        ? <Link key={path} title={path} style={{paddingLeft:indent}} aria-current={selected === path ? "true" : undefined}
            href={href("repo",{server:String(repo.server.id),repo:repo.name,tab:"paths",path})} prefetch={false}>{label}</Link>
        : <span key={path} style={{paddingLeft:indent}}>{label}</span>;
    })}
  </nav>;
}

export async function SvnDashboard({view, params}: {view: View; params: Params}) {
  const query: Query = queryOf(await params);
  const { repos: all, servers } = await loadSvn();
  if (view === "repo" && !query.server) {
    query.server = query.repo ? "1" : String(all.find(r=>r.inventory)?.server.id ?? all[0]?.server.id ?? servers[0]?.id ?? "");
  }
  const server = query.server || "";
  const sources = server ? servers.filter(s=>String(s.id)===server) : servers;
  const { repo, repos, users, sheets } = buildView(all, view, query);
  if (view === "repo" && repo) query.repo = repo.name;
  const inventory = repo?.inventory;
  const current = view === "repo" ? repo?.name : query.user;
  const path = inventory?.paths[pathIndex(inventory,query)];
  const options = view === "overview" ? ["正常","已过期",...issueLabels] : view === "user" ? query.user ? levelOptions : []
    : query.tab === "paths" ? Object.values(rights) : query.tab === "groups" ? ["空用户组"] : levelOptions;
  const placeholder = view === "overview" || (view === "user" && query.user) ? "仓库名称 / 负责人"
    : view === "repo" && query.tab !== "paths" ? "用户名 / 用户组" : "搜索用户名";
  const filter = <Filters view={view} query={query} options={options} placeholder={placeholder}/>;
  const main = sheets.at(-1);
  const url = new URLSearchParams({ ...query, view });
  const tab = ["groups","paths"].includes(query.tab) ? query.tab : "accounts";
  return <Shell section="SVN数据" title={titles[view]} actions={
    <div className="toolbar svn-actions">
      <ServerSelect view={view} selected={server} user={query.user} servers={servers.map(({id,label})=>({id,label}))}/>
      <Freshness servers={sources} initialNow={Date.now()}/>
      {main && repos.length > 0 && <a className="btn" href={"/api/svn/export?" + url}>导出 Excel</a>}
    </div>}>
    <div className="svn">
      {!repos.length && <div className="notice">尚未收到 SVN 仓库数据，请管理员在「平台设置 → SVN 管理」配置采集。</div>}
        {sources.some(s=>s.status.failed) && <div className="notice warning">有仓库采集异常。标记为「上次数据」的仓库仍参与统计，暂无数据的仓库不计入权限统计。</div>}
        {view === "overview" ? <Overview server={server} repos={repos} users={users}/> :
          <div className="toolbar svn-switch">
            <Switcher server={server} view={view} selected={current ?? ""} options={view === "repo" ? repos.map(r=>r.name) : [...users.keys()].sort()}/>
            {view === "user" && (query.user ? <Link className="link" href={href("user",{server})}>全部用户</Link> : <span>同名账号跨库汇总，仅统计 SVN 账号。</span>)}
            {view === "repo" && <Link className="link" href={href("overview")}>返回仓库汇总</Link>}
          </div>}
        {view === "user" && !!query.user && <Distribution user accounts={(users.get(query.user) ?? []).map(item => item.account)}/>}
        {view === "repo" && (repo ? <RepoInfo repo={repo}/> : repos.length ?
          <div className="notice warning">找不到这个仓库，请重新选择。</div> :
          <section className="card"><div className="card-head"><h2>仓库信息与账号权限分布</h2></div>
            <div className="empty">采集后选择仓库，可查看用户列表、用户组和目录权限。</div></section>)}
        {view === "repo" && inventory && repo && <nav className="svn-tabs">
          {Object.entries({accounts:"用户列表",groups:"用户组",paths:"目录权限"}).map(([key,label]) =>
            <Link key={key} aria-current={tab === key ? "page" : undefined} href={href("repo",{server,repo:repo.name,tab:key})}>{label}</Link>)}
        </nav>}
        {main && (view === "repo" && tab === "paths" && path && inventory && repo
          ? <section className="card svn-paths">
            <PathTree data={inventory} repo={repo} selected={path.path}/>
            <div>
              <div className="svn-path-title"><h2>{path.path}</h2><span>匿名访问　{rights[path.anonymous.right]}</span></div>
              <h3 className="section-title">{sheets[0].title}</h3>
              <Grid fixed sheet={sheets[0]} view={view} query={query}/>
              <div className="svn-path-title"><h3 className="section-title">{main.title}</h3>{filter}</div>
              <Grid sheet={main} view={view} query={query}/>
            </div>
          </section>
          : <section className="card" id="summary">
            <div className="card-head"><h2>{main.title}</h2>{filter}</div>
            <Grid sheet={main} view={view} query={query}/>
          </section>)}
    </div>
  </Shell>;
}
