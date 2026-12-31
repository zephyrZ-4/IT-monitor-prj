import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ensureSchema, pool } from "@/lib/db";
import { openSecret, sealSecret, secretPrefix } from "./secrets";
import { parseCollection, type Inventory } from "./permissions";
import type { SvnServer } from "./status";

export type Repo = {
  server: Pick<SvnServer, "id" | "label" | "baseUrl">;
  name: string; manager: string; employeeId: string; collected: string | null;
  error: string; inventory: Inventory | null;
};
export class SvnError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export function sourceId(value: unknown) {
  if (value === undefined) return 1; // Old clients have no server parameter.
  if ((typeof value !== "number" && typeof value !== "string") ||
      !/^[1-9]\d*$/.test(String(value)) || Number(value) > 2147483647) throw new SvnError("服务器编号无效");
  return Number(value);
}

export async function loadSvn(includeDisabled = false) {
  await ensureSchema();
  const result = await pool().query(`
    SELECT c.id, c.label, c.base_url, c.enabled, last_success, last_attempt, accepted, failed,
      secret_encrypted<>'' AS configured, secret_encrypted<>'' AND NOT starts_with(secret_encrypted,$2) AS legacy,
      name, manager, employee_id, collected_at, error, inventory
    FROM svn_collection c LEFT JOIN svn_repositories r ON r.source_id=c.id AND r.active
    WHERE c.enabled OR $1 ORDER BY c.id, name COLLATE "C"`, [includeDisabled,secretPrefix]);
  const servers = new Map<number, SvnServer>();
  const repos: Repo[] = [];
  for (const row of result.rows) {
    const server = { id: row.id, label: row.label, baseUrl: row.base_url };
    if (!servers.has(row.id)) servers.set(row.id, {
      ...server, enabled: row.enabled, configured: row.configured, legacy: row.legacy,
      status: {
        lastSuccess: row.last_success?.toISOString() ?? null, lastAttempt: row.last_attempt?.toISOString() ?? null,
        accepted: row.accepted, failed: row.failed,
      },
    });
    if (row.name) repos.push({
      server, name: row.name, manager: row.manager, employeeId: row.employee_id,
      collected: row.collected_at?.toISOString() ?? null, error: row.error, inventory: row.inventory,
    });
  }
  return { repos, servers: [...servers.values()] };
}

export function normalizeUrl(value: unknown) {
  const input = typeof value === "string" ? value.trim() : "";
  try {
    if (!input || /[\s\\?#@\x00-\x1f]/.test(input) || input.startsWith("/")) throw Error();
    const url = new URL(input.includes("://") ? input : "svn://" + input);
    if (!["svn:", "svn+ssh:", "https:", "http:"].includes(url.protocol) || !url.hostname ||
        url.username || url.password || url.port === "0" || url.hostname.includes("%")) throw Error();
    url.hostname = url.hostname.toLowerCase();
    return url.href.replace(/\/+$/, "");
  } catch {
    throw new SvnError("请输入服务器 IP 或完整的 SVN 根地址，如 svn://svn.example.com:3690，不要包含账号或密码");
  }
}

export async function saveServer(input: Record<string, unknown>) {
  const label = typeof input.label === "string" ? input.label.trim() : "";
  if (!label || /[\x00-\x1f]/.test(label)) throw new SvnError("请填写服务器名称");
  const base = normalizeUrl(input.baseUrl);
  await ensureSchema();
  try {
    const result = input.action === "create"
      ? await pool().query("INSERT INTO svn_collection (label,base_url) VALUES ($1,$2) RETURNING id", [label,base])
      : await pool().query("UPDATE svn_collection SET label=$1,base_url=$2 WHERE id=$3 RETURNING id",
          [label,base,sourceId(input.server)]);
    if (!result.rowCount) throw new SvnError("服务器不存在",404);
    return result.rows[0].id as number;
  } catch (error) {
    if ((error as {code?: string}).code === "23505") throw new SvnError("服务器名称或地址已存在",409);
    throw error;
  }
}

export async function setEnabled(id: number, enabled: boolean) {
  await ensureSchema();
  const result = await pool().query("UPDATE svn_collection SET enabled=$2 WHERE id=$1", [id,enabled]);
  if (!result.rowCount) throw new SvnError("服务器不存在",404);
}

export async function rotateKey(id = 1) {
  await ensureSchema();
  const secret = randomBytes(32).toString("hex");
  const encrypted = await sealSecret(id,secret).catch(() => {
    throw new SvnError("无法保存 SVN 密钥，请检查平台 var/svn-keys 目录的读写权限和密钥文件。",500);
  });
  const result = await pool().query("UPDATE svn_collection SET secret_encrypted=$1,last_timestamp=0 WHERE id=$2 AND enabled", [encrypted,id]);
  if (!result.rowCount) throw new SvnError("服务器不存在或已停用",404);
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
    WHERE source_id=$5 AND active AND name=ANY($3::text[]) AND
      (SELECT count(*) FROM svn_repositories WHERE source_id=$5 AND active AND name=ANY($3::text[]))=$4`,
    [input.action === "clear" ? "" : manager, input.action === "clear" ? "" : employeeId, names, names.length, sourceId(input.server)]);
  if (!result.rowCount) throw new SvnError("仓库列表有变化，请刷新后重试", 409);
  return result.rowCount;
}

export async function receiveSvn(raw: Buffer, timestamp: string, signature: string, id = 1) {
  if (!/^\d{13}$/.test(timestamp) || Math.abs(Date.now() - Number(timestamp)) > 300_000)
    throw new SvnError("采集时间无效，请检查两台服务器时钟", 401);
  if (!/^[0-9a-f]{64}$/.test(signature)) throw new SvnError("需要采集签名", 401);
  await ensureSchema();
  const { rows: [config] } = await pool().query("SELECT secret_encrypted FROM svn_collection WHERE id=$1 AND enabled", [id]);
  if (!config) throw new SvnError("服务器不存在或已停用",401);
  if (!config.secret_encrypted) throw new SvnError("尚未生成采集密钥",401);
  const key = await openSecret(id,config.secret_encrypted).catch(() => {
    throw new SvnError("无法读取 SVN 采集密钥，请检查密钥存储或在 SVN 管理中更换本台密钥。",500);
  });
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
      WHERE id=$5 AND enabled AND last_timestamp<$1 AND secret_encrypted=$4`,
      [timestamp, accepted, failed, config.secret_encrypted,id]);
    if (!updated.rowCount) throw new SvnError("重复或过期的采集请求", 409);
    // A missing root or failed scan must not erase the last readable inventory.
    if (accepted) await db.query("UPDATE svn_repositories SET active=false WHERE source_id=$2 AND active AND NOT (name=ANY($1::text[]))", [repos.map(r => r.name),id]);
    await db.query(`
      INSERT INTO svn_repositories (source_id,name,inventory,error,collected_at)
      SELECT $2,name,inventory,error,CASE WHEN inventory IS NOT NULL THEN now() END
      FROM jsonb_to_recordset($1::jsonb) AS incoming(name text,inventory jsonb,error text)
      ON CONFLICT(source_id,name) DO UPDATE SET active=true,error=excluded.error,
        inventory=coalesce(excluded.inventory,svn_repositories.inventory),
        collected_at=coalesce(excluded.collected_at,svn_repositories.collected_at)`, [JSON.stringify(repos),id]);
    await db.query("COMMIT");
    return { accepted, failed, errors: repos.filter(r => r.error).map(r => r.name) };
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally { db.release(); }
}
