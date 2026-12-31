import { formatDate } from "@/lib/format";
import { levels, rights, type Access, type Account, type Inventory } from "./permissions";
import type { Repo } from "./store";
import { overdue, overdueHours } from "./status";

export const routes = { overview: "/svn", repo: "/svn/repositories", user: "/svn/users" };
export type View = keyof typeof routes;
export const titles = { overview: "数据总览", repo: "仓库详情", user: "用户详情" };
export type Query = Record<string, string>;
export type Params = Promise<Record<string, string | string[] | undefined>>;
export function queryOf(params: Awaited<Params>) {
  const q: Query = {};
  for (const key of ["server","repo","user","tab","path","q","filter","sort","order","page"]) {
    if (typeof params[key] === "string" && params[key]) q[key] = params[key];
  }
  return q;
}
export function href(view: View, query: Query = {}) {
  const qs = new URLSearchParams(Object.entries(query).filter(([,v]) => v)).toString();
  return routes[view] + (qs ? "?" + qs : "");
}
export function collected(repo: Repo) {
  return repo.collected ? formatDate(repo.collected) : "未采集到";
}
export function owner(repo: Repo) {
  return repo.manager ? repo.manager + "（" + repo.employeeId + "）" : "未配置";
}
export function repoUrl(repo: Repo) {
  return repo.server.baseUrl + "/" + encodeURIComponent(repo.name);
}

type Cell = string | number;
export type Row = { server?: string; cells: Cell[]; details?: Cell[][] };
export type Sheet = { title: string; headers: string[]; rows: Row[]; detailHeaders?: string[] };
export type UserRepo = { repo: Repo; account: Account };
export function countLevels(accounts: Account[]) {
  return [
    accounts.filter(a => a.level.endsWith("读写")).length,
    accounts.filter(a => a.level.endsWith("只读")).length,
    accounts.filter(a => a.level === "无权限").length,
  ];
}
export function indexUsers(repos: Repo[]) {
  const people = new Map<string, UserRepo[]>();
  for (const repo of repos) {
    for (const account of repo.inventory?.accounts ?? []) {
      const entries = people.get(account.name) ?? [];
      entries.push({ repo, account });
      people.set(account.name, entries);
    }
  }
  return people;
}
function source(access: Access, path: string) {
  return (access.origin === path ? "" : "继承自 " + access.origin + " · ") + access.source;
}
function details(inventory: Inventory, account: Account) {
  return inventory.paths.map(({path}, i) => [path, rights[account.access[i].right], source(account.access[i], path)]);
}
const detailHeaders = ["目录路径", "生效权限", "权限来源"];
export const repoStatus = (repo: Repo) => {
  const label = repo.error ? repo.error + (repo.inventory ? " · 上次数据" : "") : "";
  if (overdue(repo.collected)) return [label, "超过 " + overdueHours + " 小时未采集"].filter(Boolean).join(" · ");
  return label || "正常";
};
const match = (q: Query, ...values: string[]) => values.some(v => v.toLowerCase().includes(q.q?.trim().toLowerCase() ?? ""));
const levelMatch = (q: Query, account: Account) => !q.filter || account.level === q.filter;
export const issueLabels = ["无权限账号", "空用户组", "配置异常", "未配负责人"];
export function issues(repo: Repo) {
  return [
    repo.inventory?.accounts.filter(a => a.level === "无权限").length ?? 0,
    repo.inventory?.groups.filter(g => !g.members.length).length ?? 0,
    Number(!!repo.error), Number(!repo.manager),
  ];
}

function overview(repos: Repo[], q: Query): Sheet {
  const rows = repos.filter(repo => {
    if (!match(q, repo.name, repo.server.label, repo.manager, repo.employeeId)) return false;
    if (q.filter === "正常") return repoStatus(repo) === "正常";
    if (q.filter === "已过期") return overdue(repo.collected);
    return !q.filter || issues(repo)[issueLabels.indexOf(q.filter)] > 0;
  }).map(repo => {
    const data = repo.inventory;
    return { server: String(repo.server.id), cells: [repo.name, repo.server.label, owner(repo), data?.accounts.length ?? "—", data?.groups.length ?? "—",
      data?.paths.filter(p => p.rules.length).length ?? "—", repoStatus(repo), collected(repo)] };
  });
  return { title: "仓库汇总", headers: ["仓库名称", "服务器", "负责人", "账号数", "用户组", "授权路径数", "采集状态", "采集时间"], rows };
}

export function pathIndex(data: Inventory, q: Query) {
  return Math.max(0, data.paths.findIndex(p => p.path === q.path));
}
function repository(data: Inventory, q: Query): Sheet[] {
  if (q.tab === "groups") {
    return [{
      title: "用户组", headers: ["用户组名", "成员数", "成员（含嵌套组）"],
      rows: data.groups.filter(g => match(q, g.name, ...g.members) && (!q.filter || !g.members.length))
        .map(g => ({ cells: [g.name, g.members.length, g.members.join("、") || "—"] })),
    }];
  }
  if (q.tab === "paths") {
    const i = pathIndex(data, q);
    const { path, rules } = data.paths[i];
    return [{
      title: "本路径授权规则", headers: ["授权对象", "类型", "配置权限"],
      rows: rules.map(([who, right]) => ({ cells: [who, who === "*" ? "所有用户" : who.startsWith("@") ? "用户组"
        : /^[~$&]/.test(who) ? "特殊规则" : "用户", rights[right]] })),
    }, {
      title: "账号生效权限", headers: ["用户名", "生效权限", "权限来源"],
      rows: data.accounts.filter(a => match(q, a.name) && (!q.filter || rights[a.access[i].right] === q.filter))
        .map(a => ({ cells: [a.name, rights[a.access[i].right], source(a.access[i], path)] })),
    }];
  }
  return [{
    title: "用户列表", headers: ["用户名", "所属用户组", "根目录权限", "权限概况"], detailHeaders,
    rows: data.accounts.filter(a => match(q, a.name, ...a.groups) && levelMatch(q, a))
      .map(a => ({ cells: [a.name, a.groups.join("、") || "—", rights[a.access[0].right], a.level], details: details(data, a) })),
  }];
}
function userView(users: Map<string, UserRepo[]>, q: Query): Sheet {
  if (!q.user) {
    const rows: Row[] = [];
    for (const [name, entries] of users) {
      if (!match(q, name)) continue;
      rows.push({ cells: [name, entries.length, ...countLevels(entries.map(e => e.account))] });
    }
    return { title: "用户列表", headers: ["用户名", "关联仓库", "含写权限", "仅只读", "无访问权限"], rows };
  }
  const rows = (users.get(q.user) ?? []).filter(({repo, account}) =>
    match(q, repo.name, repo.server.label, repo.manager, repo.employeeId) && levelMatch(q, account))
    .map(({repo, account}) => ({ server: String(repo.server.id), cells: [repo.name, repo.server.label, owner(repo), account.groups.join("、") || "—", account.level, repoStatus(repo), collected(repo)],
      details: details(repo.inventory!, account) }));
  return { title: "仓库权限明细", headers: ["仓库名称", "服务器", "负责人", "所属用户组", "权限概况", "采集状态", "采集时间"], rows, detailHeaders };
}

export function buildView(all: Repo[], view: View, q: Query) {
  // A pre-upgrade repository link always referred to the original server.
  const server = q.server || (view === "repo" && q.repo ? "1" : "");
  const repos = server ? all.filter(r => String(r.server.id) === server) : all;
  const users = indexUsers(repos);
  const repo = q.repo ? repos.find(r => r.name === q.repo) : repos.find(r => r.inventory) ?? repos[0];
  const sheets = view === "overview" ? [overview(repos, q)] : view === "user" ? [userView(users, q)]
    : repo?.inventory ? repository(repo.inventory, q) : [];
  for (const sheet of sheets) {
    const index = sheet.headers.indexOf(q.sort);
    const column = index < 0 ? 0 : index;
    const direction = index >= 0 && q.order === "desc" ? -1 : 1;
    sheet.rows.sort((a,b) => {
      const x = a.cells[column], y = b.cells[column];
      return direction * (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y),"zh-CN",{numeric:true}));
    });
  }
  return { sheets, users, repo, repos };
}
export const levelOptions = levels;
