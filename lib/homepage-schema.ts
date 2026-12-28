import type { PoolClient } from "pg";

export async function initializeHomepage(db: PoolClient) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS homepage_announcements (
      id BIGSERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('draft','published','unpublished')),
      pinned BOOLEAN NOT NULL DEFAULT false,
      published_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS homepage_docs (
      id BIGSERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      sort INTEGER NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT true,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS homepage_platforms (
      id BIGSERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      sort INTEGER NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT true,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS homepage_shortcuts (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      items JSONB NOT NULL DEFAULT '[]'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  if (!(await db.query("SELECT 1 FROM homepage_shortcuts WHERE id=1")).rowCount) {
    await db.query("INSERT INTO homepage_shortcuts(id, items) VALUES (1, $1::jsonb)", [JSON.stringify(["tickets", "lookup", "cluster", "opinions"])]);
  }
}
