import { pool } from "@/lib/db";
import { serverConfig } from "./config";

export type Limits = { maxBytes: number; perMinute: number };

export async function limits(update?: Limits): Promise<Limits> {
  const db = pool();
  await db.query("CREATE TABLE IF NOT EXISTS converter_limits (singleton boolean PRIMARY KEY CHECK(singleton), max_bytes int NOT NULL, per_minute int NOT NULL)");
  if (update) {
    await db.query(`INSERT INTO converter_limits VALUES(true,$1,$2)
      ON CONFLICT(singleton) DO UPDATE SET max_bytes=$1,per_minute=$2`, [update.maxBytes, update.perMinute]);
    return update;
  }
  const row = (await db.query("SELECT * FROM converter_limits WHERE singleton")).rows[0];
  return { maxBytes: row?.max_bytes ?? serverConfig.maxUploadBytes, perMinute: row?.per_minute ?? 18 };
}
