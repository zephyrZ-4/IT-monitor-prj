import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ensureSchema, pool } from "@/lib/db";
import { encryptPat, decryptPat } from "@/lib/polarion-secret";
import { parseCollection, type Inventory } from "./permissions";
import type { CollectionStatus } from "./status";

export type Repo = {
  name: string; manager: string; employeeId: string; collected: string | null;
  error: string; inventory: Inventory | null;
};
export class SvnError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export async function loadSvn() {
  await ensureSchema();
  const result = await pool().query(`
    SELECT last_success, last_attempt, accepted, failed, secret_encrypted<>'' AS configured,
      name, manager, employee_id, collected_at, error, inventory
    FROM svn_collection LEFT JOIN svn_repositories ON active
    ORDER BY name COLLATE "C"`);
  const first = result.rows[0];
  const status: CollectionStatus = {
    lastSuccess: first.last_success?.toISOString() ?? null, lastAttempt: first.last_attempt?.toISOString() ?? null,
    accepted: first.accepted, failed: first.failed,
  };
  const repos: Repo[] = result.rows.filter(r => r.name).map(row => ({
    name: row.name, manager: row.manager, employeeId: row.employee_id,
    collected: row.collected_at?.toISOString() ?? null, error: row.error, inventory: row.inventory,
  }));
  return { repos, configured: Boolean(first.configured), status };
}

export async function rotateKey() {
  await ensureSchema();
  const secret = randomBytes(32).toString("hex");
  if (!/^[0-9a-f]{64}$/i.test(process.env.POLARION_SETTINGS_KEY ?? "")) {
    throw new SvnError("请先设置平台加密密钥 POLARION_SETTINGS_KEY，保留已有密钥。");
  }
  await pool().query("UPDATE svn_collection SET secret_encrypted=$1,last_timestamp=0 WHERE id=1", [encryptPat(secret)]);
  return secret;
}

export async function saveManagers(input: Record<string, unknown>) {
  const names = input.names;
  if (!Array.isArray(names) || !names.length || names.some(name => typeof name !== "string"))
    throw new SvnError("请先选择仓库");
  const manager = typeof input.manager === "string" ? input.manager.trim() : "";
  const employeeId = typeof input.employeeId === "string" ? input.employeeId.trim() : "";
  if (input.action !== "clear" && (!manager || !employeeId || /[\x00-\x1f]/.test(manager + employeeId))) {
    throw new SvnError("请填写负责人姓名和工号");
  }
  await ensureSchema();
  const result = await pool().query(`
    UPDATE svn_repositories SET manager=$1, employee_id=$2
    WHERE active AND name=ANY($3::text[]) AND
      (SELECT count(*) FROM svn_repositories WHERE active AND name=ANY($3::text[]))=$4`,
    [input.action === "clear" ? "" : manager, input.action === "clear" ? "" : employeeId, names, names.length]);
  if (!result.rowCount) throw new SvnError("仓库列表有变化，请刷新后重试", 409);
  return result.rowCount;
}

export async function receiveSvn(raw: Buffer, timestamp: string, signature: string) {
  if (!/^\d{13}$/.test(timestamp) || Math.abs(Date.now() - Number(timestamp)) > 300_000)
    throw new SvnError("采集时间无效，请检查两台服务器时钟", 401);
  if (!/^[0-9a-f]{64}$/.test(signature)) throw new SvnError("需要采集签名", 401);
  await ensureSchema();
  const { rows: [config] } = await pool().query("SELECT secret_encrypted FROM svn_collection WHERE id=1");
  const key = decryptPat(config.secret_encrypted, "SVN 采集密钥");
  if (!key || !timingSafeEqual(Buffer.from(signature, "hex"), createHmac("sha256", key).update(timestamp + ".").update(raw).digest())) {
    throw new SvnError("采集签名无效", 401);
  }
  let repos;
  try { repos = parseCollection(JSON.parse(raw.toString("utf8"))); }
  catch { throw new SvnError("仓库清单无效，已保留原数据"); }
  const accepted = repos.filter(r => r.inventory).length;
  const failed = repos.length - accepted;
  const db = await pool().connect();
  try {
    await db.query("BEGIN");
    const updated = await db.query(`
      UPDATE svn_collection SET last_timestamp=$1, last_attempt=now(),accepted=$2,failed=$3,
        last_success=CASE WHEN $2::integer>0 THEN now() ELSE last_success END
      WHERE id=1 AND last_timestamp<$1 AND secret_encrypted=$4`,
      [timestamp, accepted, failed, config.secret_encrypted]);
    if (!updated.rowCount) throw new SvnError("重复或过期的采集请求", 409);
    // A missing root or failed scan must not erase the last readable inventory.
    if (accepted) await db.query("UPDATE svn_repositories SET active=false WHERE active AND NOT (name=ANY($1::text[]))", [repos.map(r => r.name)]);
    await db.query(`
      INSERT INTO svn_repositories (name,inventory,error,collected_at)
      SELECT name,inventory,error,CASE WHEN inventory IS NOT NULL THEN now() END
      FROM jsonb_to_recordset($1::jsonb) AS incoming(name text,inventory jsonb,error text)
      ON CONFLICT(name) DO UPDATE SET active=true,error=excluded.error,
        inventory=coalesce(excluded.inventory,svn_repositories.inventory),
        collected_at=coalesce(excluded.collected_at,svn_repositories.collected_at)`, [JSON.stringify(repos)]);
    await db.query("COMMIT");
    return { accepted, failed, errors: repos.filter(r => r.error).map(r => r.name) };
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally { db.release(); }
}
