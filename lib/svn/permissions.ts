// The repository name is part of every account's identity. Only the user view
// aggregates identical (case-sensitive) names across repositories.
export type Right = "" | "r" | "rw";
type Rule = [string, Right];
export type Access = { right: Right; source: string; origin: string };
export type Account = { name: string; groups: string[]; level: string; access: Access[] };
export type Inventory = {
  accounts: Account[];
  groups: { name: string; members: string[] }[];
  paths: { path: string; rules: Rule[]; anonymous: Access }[];
  auth: Right;
  anon: Right;
};
export type ReceivedRepo = { name: string; inventory: Inventory | null; error: string };
export const rights = { "": "无权限", r: "只读", rw: "读写" };
export const levels = ["全库读写", "部分读写", "全库只读", "部分只读", "无权限"];
const modes = new Map<string, Right>([["none", ""], ["read", "r"], ["write", "rw"]]);

function check(value: unknown): asserts value {
  if (!value) throw new Error("无效的 SVN 采集数据");
}
function text(input: unknown) {
  check(typeof input === "string" && input.trim() && !/[\x00-\x1f]/.test(input));
  return input;
}
function list(input: unknown): unknown[] {
  check(Array.isArray(input));
  return input;
}
function object(input: unknown): Record<string, unknown> {
  check(input && typeof input === "object" && !Array.isArray(input));
  return input as Record<string, unknown>;
}
function pairs<T>(input: unknown, parse: (v: unknown) => T) {
  const map = new Map<string, T>();
  for (const pair of list(input)) {
    check(Array.isArray(pair) && pair.length === 2);
    const name = text(pair[0]);
    check(!map.has(name));
    map.set(name, parse(pair[1]));
  }
  return map;
}
function parseRight(value: unknown): Right {
  if (value === "wr") return "rw";
  check(value === "rw" || value === "r" || value === "");
  return value;
}
function levelOf(access: Access[]) {
  const write = access.filter(a => a.right === "rw").length;
  if (write) return write === access.length ? levels[0] : levels[1];
  const read = access.filter(a => a.right === "r").length;
  return read === access.length ? levels[2] : read ? levels[3] : levels[4];
}
export function parentPath(path: string) {
  return path.slice(0, path.lastIndexOf("/")) || "/";
}

export function resolveInventory(name: string, data: Record<string, unknown>): Inventory {
  const users = list(data.users).map(text);
  check(new Set(users).size === users.length && users.every(u => !u.includes("=")));
  const auth = modes.get(text(data.auth)), anon = modes.get(text(data.anon));
  check(auth !== undefined && anon !== undefined && typeof data.restricted === "boolean");
  const aliases = pairs(data.aliases, text);
  const rawGroups = pairs(data.groups, value => list(value).map(text));
  const expanded = new Map<string, Set<string>>();
  const visiting = new Set<string>();
  function alias(token: string) {
    if (!token.startsWith("&")) return token;
    const value = aliases.get(token.slice(1));
    check(value);
    return value;
  }
  function members(group: string): Set<string> {
    const known = expanded.get(group);
    if (known) return known;
    const entries = rawGroups.get(group);
    check(entries && !visiting.has(group));
    visiting.add(group);
    const result = new Set<string>();
    for (const entry of entries) {
      if (entry.startsWith("@")) members(entry.slice(1)).forEach(u => result.add(u));
      else result.add(alias(entry));
    }
    visiting.delete(group);
    expanded.set(group, result);
    return result;
  }
  const groups = [...rawGroups.keys()].map(name => ({ name, members: [...members(name)] }));

  // A repository-qualified section overrides the unqualified section at the same path.
  const sections = pairs(data.paths, input => [...pairs(input, parseRight)]);
  const byPath = new Map<string, Rule[]>([["/", []]]);
  for (const key of sections.keys()) {
    if (!key.startsWith("/") && !key.startsWith(name + ":/")) continue;
    const path = key.startsWith("/") ? key : key.slice(name.length + 1);
    check(!path.includes("//") && (path === "/" || !path.endsWith("/")) && !/\/\.{1,2}(\/|$)/.test(path));
    const rules = sections.get(name + ":" + path) ?? sections.get(path)!;
    for (const [subject] of rules) {
      const token = subject.replace(/^~/, "");
      check(token && !token.startsWith("~") && !["~*", "~"].includes(subject));
      if (token.startsWith("@")) members(token.slice(1));
      if (token.startsWith("&")) alias(token);
      if (token.startsWith("$")) check(["$anonymous", "$authenticated"].includes(token));
    }
    byPath.set(path, rules);
  }
  check(data.restricted || !sections.size);
  const ordered = [...byPath.keys()].sort((a,b) => a < b ? -1 : a > b ? 1 : 0);
  const parents = ordered.map(path => {
    let parent = parentPath(path);
    while (!byPath.has(parent)) parent = parentPath(parent);
    return ordered.indexOf(parent);
  });

  function matches(subject: string, user: string | null): boolean {
    if (subject.startsWith("~")) return !matches(subject.slice(1), user);
    if (subject === "*") return true;
    if (subject === "$anonymous") return user === null;
    if (subject === "$authenticated") return user !== null;
    if (user === null) return false;
    return subject.startsWith("@") ? members(subject.slice(1)).has(user) : alias(subject) === user;
  }

  function evaluate(user: string | null): Access[] {
    const ceiling = user === null ? anon! : auth!;
    const result: Access[] = [];
    for (const [index, path] of ordered.entries()) {
      const applicable = byPath.get(path)!.filter(([subject]) => matches(subject, user));
      if (!applicable.length && path !== "/") {
        result.push(result[parents[index]]);
        continue;
      }
      // Combine grants at the closest matching path, then apply svnserve's upper bound.
      const grant = applicable.reduce<Right>((best, [,r]) => best.length >= r.length ? best : r, data.restricted ? "" : ceiling);
      const capped = grant.length > ceiling.length;
      const right = capped ? ceiling : grant;
      let source = applicable.filter(([, r]) => r === grant).map(([s]) => s === "*" ? "所有用户" : s).join("、");
      if (!source) source = data.restricted ? "未匹配授权" : "全库配置";
      if (capped) source += user === null ? "（匿名限制）" : "（登录限制）";
      result.push({ right, source, origin: path });
    }
    return result;
  }
  const anonymous = evaluate(null);
  const paths = ordered.map((path, i) => ({ path, rules: byPath.get(path)!, anonymous: anonymous[i] }));
  const accounts = users.map(user => {
    const access = evaluate(user);
    return { name: user, groups: groups.filter(g => members(g.name).has(user)).map(g => g.name), access, level: levelOf(access) };
  });
  return { accounts, groups, paths, auth, anon };
}

export function parseCollection(value: unknown): ReceivedRepo[] {
  const body = object(value);
  const names = new Set<string>();
  const repos = list(body.repositories);
  check(body.version === 1 && repos.length);
  return repos.map(item => {
    const data = object(item);
    const name = text(data.name);
    check(!names.has(name) && !/[\\/]/.test(name) && name !== "." && name !== "..");
    names.add(name);
    if (data.error === "config") return { name, inventory: null, error: "无法读取本库配置" };
    try {
      return { name, inventory: resolveInventory(name, data), error: "" };
    } catch {
      return { name, inventory: null, error: "权限规则无法判定" };
    }
  });
}
