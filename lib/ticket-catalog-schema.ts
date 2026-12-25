import type { PoolClient } from "pg";
import { ticketCategories } from "@/lib/ticket-types";

export async function initializeTicketCatalog(db: PoolClient) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS ticket_catalog_categories (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT '▤',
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
}
