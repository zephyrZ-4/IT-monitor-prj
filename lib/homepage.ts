import { ensureSchema, pool } from "@/lib/db";
import { ticketTypeEntries } from "@/lib/ticket-types";
import { catalogTemplates } from "@/lib/ticket-catalog";

export const HOMEPAGE_ANNOUNCEMENT_LIMIT = 5;
export const HOMEPAGE_SHORTCUT_LIMIT = 4;

export const homepageShortcutCatalog = [
  { id: "tickets", href: "/tickets", label: "提交工单" },
  { id: "lookup", href: "/tickets/lookup", label: "工单查询" },
  { id: "cluster", href: "/cluster", label: "集群数据总览" },
  { id: "opinions", href: "/polarion/opinions", label: "Polarion 意见填写" },
  { id: "procedure", href: "/polarion/procedure", label: "验证规程" },
  { id: "experts", href: "/polarion/experts", label: "批量增加专家" },
  { id: "analysis", href: "/analysis", label: "分析总览" },
  ...ticketTypeEntries.filter(([, entry]) => !entry.legacy).map(([id, entry]) => ({ id: "ticket-" + id, href: entry.href, label: entry.label })),
] as const;

export type HomepageShortcut = { id: string; href: string; label: string };
export type HomepageShortcutId = string;
export type HomepageAnnouncement = {
  id: string; title: string; body: string; status: "draft" | "published" | "unpublished";
  pinned: boolean; publishedAt: string | null; updatedAt: string;
};
export type HomepageDoc = { id: string; title: string; url: string; sort: number; enabled: boolean };
export type HomepagePlatform = HomepageDoc;
export type HomepagePublic = {
  announcements: Pick<HomepageAnnouncement, "id" | "title" | "body" | "pinned" | "publishedAt">[];
  docs: Pick<HomepageDoc, "id" | "title" | "url">[];
  platforms: Pick<HomepagePlatform, "id" | "title" | "url">[];
  shortcuts: { id: string; href: string; label: string }[];
};
export type HomepageAdmin = {
  announcements: HomepageAnnouncement[];
  docs: HomepageDoc[];
  platforms: HomepagePlatform[];
  shortcuts: string[];
  catalog: HomepageShortcut[];
};

const shortcutIds = new Set<string>(homepageShortcutCatalog.map(item => item.id));

export async function liveHomepageShortcutCatalog(): Promise<HomepageShortcut[]> {
  const templates = await catalogTemplates();
  return [
    ...homepageShortcutCatalog,
    ...templates.filter(item => item.status === "published").map(item => ({ id: "ticket-" + item.id, href: "/tickets/form/" + item.id, label: item.name })),
  ];
}

function text(value: unknown, label: string, max: number) {
  if (typeof value !== "string") throw new Error(`请填写${label}`);
  const result = value.trim();
  if (!result || result.length > max) throw new Error(`${label}长度须为 1-${max} 个字符`);
  return result;
}

function normalizeHttpUrl(value: unknown, emptyMessage: string, invalidMessage: string) {
  if (typeof value !== "string" || !value.trim()) throw new Error(emptyMessage);
  let url: URL;
  try { url = new URL(value.trim()); }
  catch { throw new Error(invalidMessage); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error(invalidMessage);
  return url.toString();
}

export function normalizeDocUrl(value: unknown) {
  return normalizeHttpUrl(value, "请填写 Docmost 分享链接", "分享链接须为完整的 HTTP 或 HTTPS 地址");
}

export function normalizePlatformUrl(value: unknown) {
  return normalizeHttpUrl(value, "请填写平台地址", "平台地址须为完整的 HTTP 或 HTTPS 地址");
}

export function normalizeShortcutIds(value: unknown, allowed: Iterable<string> = shortcutIds) {
  if (!Array.isArray(value)) throw new Error("常用入口无效");
  const allowedIds = allowed instanceof Set ? allowed : new Set(allowed);
  const ids = value.map(item => {
    if (typeof item !== "string" || !allowedIds.has(item)) throw new Error("常用入口只能选择平台已有的公开功能");
    return item;
  });
  if (new Set(ids).size !== ids.length) throw new Error("常用入口不能重复");
  if (ids.length > HOMEPAGE_SHORTCUT_LIMIT) throw new Error("首页最多显示 4 个常用入口");
  return ids;
}

export function resolveShortcuts(ids: string[], catalog: readonly HomepageShortcut[] = homepageShortcutCatalog) {
  const selected = ids.map(id => catalog.find(item => item.id === id)).filter((item): item is HomepageShortcut => !!item);
  return (selected.length ? selected : catalog.slice(0, HOMEPAGE_SHORTCUT_LIMIT)).slice(0, HOMEPAGE_SHORTCUT_LIMIT);
}

export function sortPublicAnnouncements<T extends { pinned: boolean; publishedAt: string | null }>(rows: T[]) {
  return [...rows].sort((a, b) => Number(b.pinned) - Number(a.pinned) || String(b.publishedAt ?? "").localeCompare(String(a.publishedAt ?? "")));
}

function parseShortcutItems(value: unknown) {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  if (typeof value === "string") {
    try { return parseShortcutItems(JSON.parse(value)); }
    catch { return []; }
  }
  return [];
}

function announcementRow(row: { id: string; title: string; body: string; status: HomepageAnnouncement["status"]; pinned: boolean; published_at: Date | null; updated_at: Date }): HomepageAnnouncement {
  return { id: row.id, title: row.title, body: row.body, status: row.status, pinned: row.pinned, publishedAt: row.published_at?.toISOString() ?? null, updatedAt: row.updated_at.toISOString() };
}

export async function homepageAdmin(): Promise<HomepageAdmin> {
  await ensureSchema();
  const db = pool();
  const [announcements, docs, platforms, shortcuts, catalog] = await Promise.all([
    db.query("SELECT id::text, title, body, status, pinned, published_at, updated_at FROM homepage_announcements ORDER BY pinned DESC, COALESCE(published_at, updated_at) DESC, id DESC"),
    db.query<HomepageDoc>("SELECT id::text, title, url, sort, enabled FROM homepage_docs ORDER BY sort, id"),
    db.query<HomepagePlatform>("SELECT id::text, title, url, sort, enabled FROM homepage_platforms ORDER BY sort, id"),
    db.query<{ items: string[] }>("SELECT items FROM homepage_shortcuts WHERE id=1"),
    liveHomepageShortcutCatalog(),
  ]);
  return {
    announcements: announcements.rows.map(announcementRow),
    docs: docs.rows,
    platforms: platforms.rows,
    shortcuts: parseShortcutItems(shortcuts.rows[0]?.items),
    catalog,
  };
}

export async function homepagePublic(): Promise<HomepagePublic> {
  const admin = await homepageAdmin();
  return {
    announcements: sortPublicAnnouncements(admin.announcements.filter(item => item.status === "published")).slice(0, HOMEPAGE_ANNOUNCEMENT_LIMIT)
      .map(({ id, title, body, pinned, publishedAt }) => ({ id, title, body, pinned, publishedAt })),
    docs: admin.docs.filter(item => item.enabled).map(({ id, title, url }) => ({ id, title, url })),
    platforms: admin.platforms.filter(item => item.enabled).map(({ id, title, url }) => ({ id, title, url })),
    shortcuts: resolveShortcuts(admin.shortcuts, admin.catalog),
  };
}

export async function saveHomepageAnnouncement(input: Record<string, unknown>) {
  await ensureSchema();
  const title = text(input.title, "公告标题", 80);
  const body = text(input.body, "公告正文", 5000);
  const id = typeof input.id === "string" && /^\d+$/.test(input.id) ? input.id : "";
  if (id) {
    const updated = await pool().query("UPDATE homepage_announcements SET title=$2, body=$3, updated_at=now() WHERE id=$1 RETURNING id", [id, title, body]);
    if (!updated.rowCount) throw new Error("公告不存在");
    return homepageAdmin();
  }
  await pool().query("INSERT INTO homepage_announcements(title, body, status) VALUES ($1,$2,'draft')", [title, body]);
  return homepageAdmin();
}

export async function setHomepageAnnouncementState(input: Record<string, unknown>) {
  await ensureSchema();
  const id = typeof input.id === "string" && /^\d+$/.test(input.id) ? input.id : "";
  if (!id) throw new Error("公告不存在");
  const statusAction = input.statusAction ?? input.action;
  if (statusAction === "publish") {
    const updated = await pool().query("UPDATE homepage_announcements SET status='published', published_at=COALESCE(published_at, now()), updated_at=now() WHERE id=$1 RETURNING id", [id]);
    if (!updated.rowCount) throw new Error("公告不存在");
  } else if (statusAction === "unpublish") {
    const updated = await pool().query("UPDATE homepage_announcements SET status='unpublished', pinned=false, updated_at=now() WHERE id=$1 RETURNING id", [id]);
    if (!updated.rowCount) throw new Error("公告不存在");
  } else if (statusAction === "pin" || statusAction === "unpin") {
    const updated = await pool().query("UPDATE homepage_announcements SET pinned=$2, updated_at=now() WHERE id=$1 AND status='published' RETURNING id", [id, statusAction === "pin"]);
    if (!updated.rowCount) throw new Error("只能置顶已发布公告");
  } else throw new Error("公告操作无效");
  return homepageAdmin();
}

export async function saveHomepageDoc(input: Record<string, unknown>) {
  await ensureSchema();
  const title = text(input.title, "文档标题", 80);
  const url = normalizeDocUrl(input.url);
  const enabled = input.enabled !== false;
  const id = typeof input.id === "string" && /^\d+$/.test(input.id) ? input.id : "";
  if (id) {
    const updated = await pool().query("UPDATE homepage_docs SET title=$2, url=$3, enabled=$4, updated_at=now() WHERE id=$1 RETURNING id", [id, title, url, enabled]);
    if (!updated.rowCount) throw new Error("文档不存在");
    return homepageAdmin();
  }
  const sort = Number((await pool().query("SELECT COALESCE(MAX(sort),0)+1 AS sort FROM homepage_docs")).rows[0].sort);
  await pool().query("INSERT INTO homepage_docs(title, url, sort, enabled) VALUES ($1,$2,$3,$4)", [title, url, sort, enabled]);
  return homepageAdmin();
}

export async function moveHomepageDoc(input: Record<string, unknown>) {
  await ensureSchema();
  const id = typeof input.id === "string" && /^\d+$/.test(input.id) ? input.id : "";
  const direction = input.direction === "up" ? -1 : input.direction === "down" ? 1 : 0;
  if (!id || !direction) throw new Error("文档排序无效");
  const docs = (await pool().query<{ id: string }>("SELECT id::text FROM homepage_docs ORDER BY sort, id")).rows;
  const index = docs.findIndex(item => item.id === id);
  const swap = index + direction;
  if (index < 0 || swap < 0 || swap >= docs.length) return homepageAdmin();
  const order = docs.map(item => item.id);
  [order[index], order[swap]] = [order[swap], order[index]];
  for (const [sort, docId] of order.entries()) await pool().query("UPDATE homepage_docs SET sort=$2, updated_at=now() WHERE id=$1", [docId, sort + 1]);
  return homepageAdmin();
}

export async function saveHomepagePlatform(input: Record<string, unknown>) {
  await ensureSchema();
  const title = text(input.title, "平台名称", 80);
  const url = normalizePlatformUrl(input.url);
  const enabled = input.enabled !== false;
  const id = typeof input.id === "string" && /^\d+$/.test(input.id) ? input.id : "";
  if (id) {
    const updated = await pool().query("UPDATE homepage_platforms SET title=$2, url=$3, enabled=$4, updated_at=now() WHERE id=$1 RETURNING id", [id, title, url, enabled]);
    if (!updated.rowCount) throw new Error("平台不存在");
    return homepageAdmin();
  }
  const sort = Number((await pool().query("SELECT COALESCE(MAX(sort),0)+1 AS sort FROM homepage_platforms")).rows[0].sort);
  await pool().query("INSERT INTO homepage_platforms(title, url, sort, enabled) VALUES ($1,$2,$3,$4)", [title, url, sort, enabled]);
  return homepageAdmin();
}

export async function moveHomepagePlatform(input: Record<string, unknown>) {
  await ensureSchema();
  const id = typeof input.id === "string" && /^\d+$/.test(input.id) ? input.id : "";
  const direction = input.direction === "up" ? -1 : input.direction === "down" ? 1 : 0;
  if (!id || !direction) throw new Error("平台排序无效");
  const platforms = (await pool().query<{ id: string }>("SELECT id::text FROM homepage_platforms ORDER BY sort, id")).rows;
  const index = platforms.findIndex(item => item.id === id);
  const swap = index + direction;
  if (index < 0 || swap < 0 || swap >= platforms.length) return homepageAdmin();
  const order = platforms.map(item => item.id);
  [order[index], order[swap]] = [order[swap], order[index]];
  for (const [sort, platformId] of order.entries()) await pool().query("UPDATE homepage_platforms SET sort=$2, updated_at=now() WHERE id=$1", [platformId, sort + 1]);
  return homepageAdmin();
}

export async function saveHomepageShortcuts(input: Record<string, unknown>) {
  await ensureSchema();
  const items = normalizeShortcutIds(input.items, (await liveHomepageShortcutCatalog()).map(item => item.id));
  await pool().query("UPDATE homepage_shortcuts SET items=$1::jsonb, updated_at=now() WHERE id=1", [JSON.stringify(items)]);
  return homepageAdmin();
}
