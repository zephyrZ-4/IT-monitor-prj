import { ensureSchema, pool } from "@/lib/db";
import { boundedNavIcon, normalizeNavIcon } from "@/lib/nav-icons";
import { ticketTypes, ticketTypeEntries, type TicketType } from "@/lib/ticket-types";
import { emptyTemplateDraft, newCategoryId, newTemplateId, validateTemplateDraft, type TemplateDraft, type TemplateSnapshot } from "@/lib/ticket-template";
import { saveApprovalPolicy } from "@/lib/approval-settings";
import { saveSubmitterRule } from "@/lib/submitter-rules";
import { assertMailRule, saveMailRule } from "@/lib/mail-settings";

export type CatalogCategory = { id: string; label: string; icon: string; sort: number; enabled: boolean; builtin: boolean };
export type CatalogTemplate = {
  id: string; categoryId: string; name: string; icon: string; status: "draft" | "published" | "disabled";
  draft: TemplateDraft; publishedVersion: number | null; sort: number;
};
export type PublicTicketLink = { href: string; label: string; icon: string; type: string };
export type PublicTicketGroup = { id: string; label: string; icon: string; links: PublicTicketLink[] };
export type TicketLookupType = { id: string; label: string; category: string; legacy: boolean };

function parseDraft(value: unknown): TemplateDraft {
  try { return validateTemplateDraft(value); }
  catch { return emptyTemplateDraft(); }
}

function templateRow(row: { id: string; category_id: string; name: string; icon: string; status: CatalogTemplate["status"]; draft: unknown; published_version: number | null; sort: number }): CatalogTemplate {
  return { id: row.id, categoryId: row.category_id, name: row.name, icon: normalizeNavIcon(row.icon) ?? "ticket", status: row.status, draft: parseDraft(row.draft), publishedVersion: row.published_version, sort: row.sort };
}

export async function catalogCategories() {
  await ensureSchema();
  return (await pool().query<CatalogCategory>("SELECT id,label,icon,sort,enabled,builtin FROM ticket_catalog_categories ORDER BY sort,id")).rows
    .map(category => ({ ...category, icon: normalizeNavIcon(category.icon) ?? (category.id === "cluster" ? "server" : category.id === "polarion" ? "document" : "folder") }));
}

export async function catalogTemplates() {
  await ensureSchema();
  return (await pool().query<{ id: string; category_id: string; name: string; icon: string; status: CatalogTemplate["status"]; draft: unknown; published_version: number | null; sort: number }>(
    "SELECT id,category_id,name,icon,status,draft,published_version,sort FROM ticket_templates ORDER BY sort,id",
  )).rows.map(templateRow);
}

export async function ticketTypeLabels() {
  const [categories, templates] = await Promise.all([catalogCategories(), catalogTemplates()]);
  const categoryLabel = Object.fromEntries(categories.map(item => [item.id, item.label]));
  const labels: Record<string, string> = {};
  for (const [id, entry] of ticketTypeEntries) labels[id] = (categoryLabel[entry.category] ?? entry.category) + " · " + entry.label;
  for (const template of templates) labels[template.id] = (categoryLabel[template.categoryId] ?? template.categoryId) + " · " + template.name;
  return labels;
}

export async function publicTicketMenu(): Promise<PublicTicketGroup[]> {
  const [categories, templates] = await Promise.all([catalogCategories(), catalogTemplates()]);
  return categories.filter(category => category.enabled).map(category => {
    const builtin = ticketTypeEntries.filter(([, entry]) => !entry.legacy && entry.category === category.id)
      .map(([id, entry]) => ({ href: entry.href, label: entry.label, icon: entry.icon, type: id }));
    const published = templates.filter(item => item.categoryId === category.id && item.status === "published")
      .map(item => ({ href: "/tickets/form/" + item.id, label: item.name, icon: item.icon, type: item.id }));
    return { id: category.id, label: category.label, icon: category.icon, links: [...builtin, ...published] };
  }).filter(group => group.links.length);
}

export async function lookupTicketTypes(): Promise<{ categories: CatalogCategory[]; types: TicketLookupType[] }> {
  const [categories, templates] = await Promise.all([catalogCategories(), catalogTemplates()]);
  const types: TicketLookupType[] = [
    ...ticketTypeEntries.map(([id, entry]) => ({ id, label: entry.label, category: entry.category, legacy: entry.legacy })),
    ...templates.filter(item => item.publishedVersion).map(item => ({ id: item.id, label: item.name, category: item.categoryId, legacy: item.status !== "published" })),
  ];
  return { categories, types };
}

export async function typesForCategory(category: string) {
  const lookup = await lookupTicketTypes();
  return lookup.types.filter(item => item.category === category).map(item => item.id);
}

export async function adminTicketCatalog() {
  const [categories, templates] = await Promise.all([catalogCategories(), catalogTemplates()]);
  return { categories, templates, builtins: ticketTypeEntries.filter(([, entry]) => !entry.legacy).map(([id, entry]) => ({ id, ...entry })) };
}

export async function adminTicketTypeOptions() {
  const catalog = await adminTicketCatalog();
  const categoryLabel = Object.fromEntries(catalog.categories.map(item => [item.id, item.label]));
  return [
    ...catalog.builtins.map(item => ({ id: item.id, label: item.label, category: item.category, categoryLabel: categoryLabel[item.category] ?? item.category })),
    ...catalog.templates.map(item => ({ id: item.id, label: item.name, category: item.categoryId, categoryLabel: categoryLabel[item.categoryId] ?? item.categoryId })),
  ];
}

function boundedName(value: unknown, label: string) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 40) throw new Error(`${label}长度须为 1-40 个字符`);
  return value.trim();
}

export async function saveCatalogCategory(input: Record<string, unknown>) {
  await ensureSchema();
  const label = boundedName(input.label, "分类名称");
  const id = typeof input.id === "string" ? input.id : "";
  if (id) {
    const current = (await pool().query<{ icon: string }>("SELECT icon FROM ticket_catalog_categories WHERE id=$1", [id])).rows[0];
    if (!current) throw new Error("分类不存在");
    const icon = input.icon === undefined ? (normalizeNavIcon(current.icon) ?? "folder") : boundedNavIcon(input.icon, "folder");
    await pool().query("UPDATE ticket_catalog_categories SET label=$2, icon=$3, updated_at=now() WHERE id=$1", [id, label, icon]);
  } else {
    const icon = boundedNavIcon(input.icon, "folder");
    const sort = Number((await pool().query("SELECT COALESCE(MAX(sort),0)+1 AS sort FROM ticket_catalog_categories")).rows[0].sort);
    await pool().query("INSERT INTO ticket_catalog_categories(id,label,icon,sort,enabled,builtin) VALUES ($1,$2,$3,$4,true,false)", [newCategoryId(), label, icon, sort]);
  }
  return adminTicketCatalog();
}

export async function setCatalogCategoryEnabled(input: Record<string, unknown>) {
  await ensureSchema();
  const id = typeof input.id === "string" ? input.id : "";
  if (!id) throw new Error("分类不存在");
  const updated = await pool().query("UPDATE ticket_catalog_categories SET enabled=$2, updated_at=now() WHERE id=$1 RETURNING id", [id, input.enabled !== false]);
  if (!updated.rowCount) throw new Error("分类不存在");
  return adminTicketCatalog();
}

export async function moveCatalogCategory(input: Record<string, unknown>) {
  await ensureSchema();
  const id = typeof input.id === "string" ? input.id : "";
  const direction = input.direction === "up" ? -1 : input.direction === "down" ? 1 : 0;
  if (!id || !direction) throw new Error("分类排序无效");
  const rows = (await pool().query<{ id: string }>("SELECT id FROM ticket_catalog_categories ORDER BY sort,id")).rows;
  const index = rows.findIndex(item => item.id === id);
  const swap = index + direction;
  if (index < 0 || swap < 0 || swap >= rows.length) return adminTicketCatalog();
  const order = rows.map(item => item.id);
  [order[index], order[swap]] = [order[swap], order[index]];
  for (const [sort, categoryId] of order.entries()) await pool().query("UPDATE ticket_catalog_categories SET sort=$2, updated_at=now() WHERE id=$1", [categoryId, sort + 1]);
  return adminTicketCatalog();
}

export async function createTicketTemplate(input: Record<string, unknown>) {
  await ensureSchema();
  const name = boundedName(input.name, "工单名称");
  const categoryId = typeof input.categoryId === "string" ? input.categoryId : "";
  const icon = boundedNavIcon(input.icon, "ticket");
  if (!(await pool().query("SELECT 1 FROM ticket_catalog_categories WHERE id=$1", [categoryId])).rowCount) throw new Error("请选择有效的工单分类");
  const id = newTemplateId();
  const sort = Number((await pool().query("SELECT COALESCE(MAX(sort),0)+1 AS sort FROM ticket_templates WHERE category_id=$1", [categoryId])).rows[0].sort);
  await pool().query("INSERT INTO ticket_templates(id,category_id,name,icon,status,draft,sort) VALUES ($1,$2,$3,$4,'draft',$5::jsonb,$6)", [id, categoryId, name, icon, JSON.stringify(emptyTemplateDraft()), sort]);
  return { ...(await adminTicketCatalog()), createdId: id };
}

export async function saveTicketTemplateDraft(input: Record<string, unknown>) {
  await ensureSchema();
  const id = typeof input.id === "string" ? input.id : "";
  const name = boundedName(input.name, "工单名称");
  const categoryId = typeof input.categoryId === "string" ? input.categoryId : "";
  const draft = validateTemplateDraft(input.draft);
  if (!(await pool().query("SELECT 1 FROM ticket_catalog_categories WHERE id=$1", [categoryId])).rowCount) throw new Error("请选择有效的工单分类");
  const current = (await pool().query<{ icon: string }>("SELECT icon FROM ticket_templates WHERE id=$1", [id])).rows[0];
  if (!current) throw new Error("工单模板不存在");
  const icon = input.icon === undefined ? (normalizeNavIcon(current.icon) ?? "ticket") : boundedNavIcon(input.icon, "ticket");
  const updated = await pool().query(
    "UPDATE ticket_templates SET name=$2, category_id=$3, icon=$4, draft=$5::jsonb, updated_at=now() WHERE id=$1 RETURNING id",
    [id, name, categoryId, icon, JSON.stringify(draft)],
  );
  if (!updated.rowCount) throw new Error("工单模板不存在");
  return adminTicketCatalog();
}

async function applyTemplateRules(id: string, draft: TemplateDraft) {
  await saveApprovalPolicy(id, draft.approval);
  await saveSubmitterRule(id, draft.submitter);
  if (draft.mail.enabled) await saveMailRule(id, { enabled: true, recipients: draft.mail.recipientIds });
  else await pool().query(`INSERT INTO oa_mail_rules(ticket_type,enabled,recipient_ids) VALUES($1,false,'{}')
    ON CONFLICT(ticket_type) DO UPDATE SET enabled=false`, [id]);
}

export async function publishTicketTemplate(input: Record<string, unknown>) {
  await ensureSchema();
  const id = typeof input.id === "string" ? input.id : "";
  const current = (await catalogTemplates()).find(item => item.id === id);
  if (!current) throw new Error("工单模板不存在");
  const draft = validateTemplateDraft(input.draft ?? current.draft);
  const name = input.name === undefined ? current.name : boundedName(input.name, "工单名称");
  const categoryId = typeof input.categoryId === "string" ? input.categoryId : current.categoryId;
  const icon = input.icon === undefined ? current.icon : boundedNavIcon(input.icon, "ticket");
  if (draft.mail.enabled) await assertMailRule({ enabled: true, recipients: draft.mail.recipientIds });
  const snapshot: TemplateSnapshot = { ...draft, name, categoryId };
  const version = (current.publishedVersion ?? 0) + 1;
  const db = await pool().connect();
  try {
    await db.query("BEGIN");
    await db.query("UPDATE ticket_templates SET name=$2, category_id=$3, icon=$4, draft=$5::jsonb, status='published', published_version=$6, updated_at=now() WHERE id=$1", [id, name, categoryId, icon, JSON.stringify(draft), version]);
    await db.query("INSERT INTO ticket_template_versions(template_id,version,snapshot) VALUES ($1,$2,$3::jsonb)", [id, version, JSON.stringify(snapshot)]);
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally { db.release(); }
  await applyTemplateRules(id, draft);
  return adminTicketCatalog();
}

export async function disableTicketTemplate(input: Record<string, unknown>) {
  await ensureSchema();
  const id = typeof input.id === "string" ? input.id : "";
  const updated = await pool().query("UPDATE ticket_templates SET status='disabled', updated_at=now() WHERE id=$1 AND published_version IS NOT NULL RETURNING id", [id]);
  if (!updated.rowCount) throw new Error("只能停用已发布的工单模板");
  return adminTicketCatalog();
}

export async function publishedTemplate(id: string) {
  await ensureSchema();
  const template = (await catalogTemplates()).find(item => item.id === id);
  if (!template || template.status !== "published" || !template.publishedVersion) return null;
  const category = (await catalogCategories()).find(item => item.id === template.categoryId);
  if (!category?.enabled) return null;
  const version = await pool().query<{ snapshot: TemplateSnapshot }>("SELECT snapshot FROM ticket_template_versions WHERE template_id=$1 AND version=$2", [id, template.publishedVersion]);
  if (!version.rowCount) return null;
  return { template, category, version: template.publishedVersion, snapshot: version.rows[0].snapshot };
}

export async function templateVersionSnapshot(id: string, version: number) {
  await ensureSchema();
  const result = await pool().query<{ snapshot: TemplateSnapshot }>("SELECT snapshot FROM ticket_template_versions WHERE template_id=$1 AND version=$2", [id, version]);
  return result.rows[0]?.snapshot ?? null;
}

export async function templateForAdmin(id: string) {
  const catalog = await adminTicketCatalog();
  const template = catalog.templates.find(item => item.id === id);
  if (!template) return null;
  return { ...catalog, template };
}

export function builtinTicketHref(type: TicketType) {
  return ticketTypes[type].href;
}
