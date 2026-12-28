import type { PoolClient } from "pg";

export async function initializePlatformBranding(db: PoolClient) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS platform_branding (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      name TEXT NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      icon_bytes BYTEA,
      icon_content_type TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  if (!(await db.query("SELECT 1 FROM platform_branding WHERE id=1")).rowCount) {
    const name = process.env.PLATFORM_NAME?.trim() || "IT监控平台";
    const subtitle = process.env.PLATFORM_SUBTITLE === undefined ? "IT MONITORING" : process.env.PLATFORM_SUBTITLE.trim();
    await db.query("INSERT INTO platform_branding(id, name, subtitle) VALUES (1, $1, $2)", [name, subtitle]);
  }
}
