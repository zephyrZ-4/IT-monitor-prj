export const NAV_ICON_NAMES = [
  "home", "ticket", "search", "server", "chart", "org", "rank", "history",
  "activity", "document", "edit", "team", "user", "account", "change",
  "resource", "issue", "password", "work", "approve", "settings", "platform",
  "upload", "login", "folder", "mail", "notice", "calendar", "download",
  "link", "security", "list", "form", "message", "warning", "check",
  "refresh", "attach", "lock", "computer", "network", "print", "star",
] as const;

export type NavIconName = (typeof NAV_ICON_NAMES)[number];

export const NAV_ICON_OPTIONS: { id: NavIconName; label: string }[] = [
  { id: "ticket", label: "工单" },
  { id: "folder", label: "文件夹" },
  { id: "form", label: "表单" },
  { id: "list", label: "列表" },
  { id: "document", label: "文档" },
  { id: "edit", label: "编辑" },
  { id: "user", label: "用户" },
  { id: "account", label: "账号" },
  { id: "team", label: "团队" },
  { id: "org", label: "部门" },
  { id: "server", label: "服务器" },
  { id: "computer", label: "电脑" },
  { id: "network", label: "网络" },
  { id: "resource", label: "资源" },
  { id: "change", label: "变更" },
  { id: "issue", label: "问题" },
  { id: "password", label: "密码" },
  { id: "lock", label: "锁定" },
  { id: "security", label: "安全" },
  { id: "work", label: "工作" },
  { id: "approve", label: "审批" },
  { id: "check", label: "完成" },
  { id: "warning", label: "警告" },
  { id: "notice", label: "通知" },
  { id: "message", label: "消息" },
  { id: "mail", label: "邮件" },
  { id: "calendar", label: "日历" },
  { id: "attach", label: "附件" },
  { id: "upload", label: "上传" },
  { id: "download", label: "下载" },
  { id: "print", label: "打印" },
  { id: "link", label: "链接" },
  { id: "search", label: "查询" },
  { id: "refresh", label: "刷新" },
  { id: "star", label: "收藏" },
  { id: "settings", label: "设置" },
  { id: "platform", label: "平台" },
  { id: "home", label: "首页" },
  { id: "chart", label: "图表" },
  { id: "rank", label: "排行" },
  { id: "history", label: "历史" },
  { id: "activity", label: "活跃" },
  { id: "login", label: "登录" },
];

const iconNames = new Set<string>(NAV_ICON_NAMES);

const legacyIcons: Record<string, NavIconName> = {
  "◫": "server",
  "▦": "document",
  "▤": "ticket",
  "✎": "edit",
  "♙": "user",
  "＋": "account",
  "+": "account",
  "☑": "check",
  "⚿": "password",
  "▥": "chart",
  "↕": "rank",
  "▧": "activity",
};

const hrefIcons: Record<string, NavIconName> = {
  "/": "home",
  "/tickets/lookup": "search",
  "/tickets/opinion": "edit",
  "/tickets/cluster/user-change": "change",
  "/tickets/cluster/account-application": "account",
  "/tickets/new": "resource",
  "/tickets/cluster/problem-handling": "issue",
  "/tickets/polarion": "user",
  "/tickets/polarion/password-recovery": "password",
  "/tickets/polarion/work-handling": "work",
  "/polarion/procedure": "document",
  "/polarion/opinions": "edit",
  "/polarion/experts": "team",
  "/cluster": "server",
  "/svn": "chart",
  "/svn/repositories": "folder",
  "/svn/users": "user",
  "/analysis": "chart",
  "/analysis/projects": "org",
  "/analysis/rankings": "rank",
  "/analysis/changes": "history",
  "/analysis/activity": "activity",
  "/approvals/login": "approve",
  "/admin/tickets": "ticket",
  "/admin/ticket-settings": "settings",
  "/admin": "upload",
  "/admin/settings": "platform",
  "/admin/login": "login",
};

export function isNavIconName(value: unknown): value is NavIconName {
  return typeof value === "string" && iconNames.has(value);
}

export function normalizeNavIcon(value: unknown): NavIconName | null {
  if (typeof value !== "string") return null;
  const icon = value.trim();
  if (isNavIconName(icon)) return icon;
  return legacyIcons[icon] ?? null;
}

export function boundedNavIcon(value: unknown, fallback: NavIconName = "ticket"): NavIconName {
  if (value == null || value === "") return fallback;
  const icon = normalizeNavIcon(value);
  if (!icon) throw new Error("请选择内置图标");
  return icon;
}

export function navIconForHref(href: string, groupId?: string): NavIconName {
  const path = href.split("?")[0];
  if (hrefIcons[path]) return hrefIcons[path];
  if (path.startsWith("/tickets/form/")) return "ticket";
  if (path.startsWith("/admin/tickets")) return "ticket";
  if (path.startsWith("/admin/ticket-settings")) return "settings";
  if (path.startsWith("/approvals")) return "approve";
  if (groupId === "cluster") return "server";
  if (groupId === "polarion") return "document";
  return "ticket";
}

export function resolveNavIcon(icon: unknown, href = "", groupId?: string): NavIconName {
  return normalizeNavIcon(icon) ?? navIconForHref(href, groupId);
}
