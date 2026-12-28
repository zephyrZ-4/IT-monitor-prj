import type { PoolClient } from "pg";
import { NAV_ICON_NAMES, normalizeNavIcon } from "@/lib/nav-icons";
import { ticketCategories } from "@/lib/ticket-types";

export async function initializeTicketCatalog(db: PoolClient) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS ticket_catalog_categories (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT 'ticket',
      sort INTEGER NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT true,
      builtin BOOLEAN NOT NULL DEFAULT false,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS ticket_templates (
      id TEXT PRIMARY KEY,
      category_id TEXT NOT NULL REFERENCES ticket_catalog_categories(id),
      name TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('draft','published','disabled')),
      draft JSONB NOT NULL,
      published_version INTEGER,
      sort INTEGER NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS ticket_template_versions (
      template_id TEXT NOT NULL REFERENCES ticket_templates(id),
      version INTEGER NOT NULL,
      snapshot JSONB NOT NULL,
      published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (template_id, version)
    );
    ALTER TABLE tickets ADD COLUMN IF NOT EXISTS template_id TEXT;
    ALTER TABLE tickets ADD COLUMN IF NOT EXISTS template_version INTEGER;
    ALTER TABLE tickets ADD COLUMN IF NOT EXISTS form_values JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE ticket_templates ADD COLUMN IF NOT EXISTS icon TEXT NOT NULL DEFAULT 'ticket';
    ALTER TABLE ticket_catalog_categories ALTER COLUMN icon SET DEFAULT 'ticket';
  `);
  const builtins = Object.entries(ticketCategories) as [string, { label: string; icon: string }][];
  for (const [index, [id, category]] of builtins.entries()) {
    await db.query(
      `INSERT INTO ticket_catalog_categories(id,label,icon,sort,enabled,builtin)
       VALUES ($1,$2,$3,$4,true,true)
       ON CONFLICT (id) DO NOTHING`,
      [id, category.label, category.icon, index + 1],
    );
  }
  const categories = (await db.query<{ id: string; icon: string }>("SELECT id,icon FROM ticket_catalog_categories")).rows;
  for (const category of categories) {
    const icon = normalizeNavIcon(category.icon) ?? (category.id === "cluster" ? "server" : category.id === "polarion" ? "document" : "folder");
    if (icon !== category.icon) await db.query("UPDATE ticket_catalog_categories SET icon=$2 WHERE id=$1", [category.id, icon]);
  }
  const templates = (await db.query<{ id: string; icon: string }>("SELECT id,icon FROM ticket_templates")).rows;
  for (const template of templates) {
    const icon = normalizeNavIcon(template.icon) ?? "ticket";
    if (icon !== template.icon) await db.query("UPDATE ticket_templates SET icon=$2 WHERE id=$1", [template.id, icon]);
  }
  const valid = NAV_ICON_NAMES as readonly string[];
  await db.query("UPDATE ticket_catalog_categories SET icon='folder' WHERE NOT (icon = ANY($1::text[]))", [valid]);
  await db.query("UPDATE ticket_templates SET icon='ticket' WHERE NOT (icon = ANY($1::text[]))", [valid]);
}
