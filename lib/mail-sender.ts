import type { PoolClient } from "pg";
import { ensureSchema, pool } from "@/lib/db";
import { OaMailError } from "@/lib/oa-mail";
import { decryptPat } from "@/lib/polarion-secret";

type MailSettings = { oa_url: string; platform_url: string; username: string; password_encrypted: string; default_recipients: string[]; version: number };

export async function mailSettings(db: PoolClient | ReturnType<typeof pool> = pool()) {
  return (await db.query<MailSettings>("SELECT * FROM oa_mail_settings WHERE id=1")).rows[0];
}

export async function mailSender() {
  await ensureSchema();
  const config = await mailSettings();
  if (!config.oa_url || !config.username || !config.password_encrypted) throw new OaMailError("请先保存 OA 发件地址、账号和密码");
  try {
    return { oaUrl: config.oa_url, username: config.username, password: decryptPat(config.password_encrypted, "OA 发件密码"), version: config.version };
  } catch { throw new OaMailError("无法读取 OA 发件密码，请检查服务器加密密钥或重新设置密码"); }
}
