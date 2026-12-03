import type { PoolClient } from "pg";
import { ensureSchema, pool } from "@/lib/db";
import { hashApproverPassword } from "@/lib/approver-auth";
import { APPROVER_PASSWORD_MAX_LENGTH, APPROVER_PASSWORD_MIN_LENGTH, isApprovalMode, isApproverId, type ApprovalPolicy, type ApproverAccount, type PublicApproval } from "@/lib/approval-types";
import type { TicketType } from "@/lib/ticket-types";

// Serialize changes to eligibility with submissions and reassignments.
export async function lockApprovalSettings(db: PoolClient, shared = false) {
  await db.query(shared ? "SELECT pg_advisory_xact_lock_shared(8042412)" : "SELECT pg_advisory_xact_lock(8042412)");
}

export async function approverAccounts(db: PoolClient | ReturnType<typeof pool> = pool()) {
  const result = await db.query<ApproverAccount>("SELECT id::text, username, name, enabled FROM ticket_approvers ORDER BY name,id");
  return result.rows;
}

async function legacyApprovalPolicy(db: PoolClient | ReturnType<typeof pool>, type: TicketType): Promise<ApprovalPolicy> {
  if (type !== "cluster-adjustment") return { mode: "none", offlineNames: [], approverIds: [] };
  const result = await db.query<{ names: string[] }>("SELECT options->'clusterApprovers' AS names FROM ticket_settings WHERE id=1");
  return { mode: "offline", offlineNames: result.rows[0]?.names ?? [], approverIds: [] };
}

export async function approvalPolicy(db: PoolClient | ReturnType<typeof pool>, type: TicketType): Promise<ApprovalPolicy> {
  const result = await db.query<ApprovalPolicy>(`SELECT mode, offline_names AS "offlineNames", approver_ids::text[] AS "approverIds"
    FROM ticket_approval_policies WHERE ticket_type=$1`, [type]);
  return result.rows[0] ?? await legacyApprovalPolicy(db, type);
}

export async function approvalOptions(db: PoolClient | ReturnType<typeof pool>, type: TicketType): Promise<PublicApproval> {
  const { mode, offlineNames, approverIds } = await approvalPolicy(db, type);
  if (mode === "none") return { mode, options: [] };
  if (mode === "offline") return { mode, options: offlineNames.map(name => ({ value: name, name })) };
  const result = await db.query<{ value: string; name: string }>(
    "SELECT id::text AS value, name FROM ticket_approvers WHERE enabled AND id=ANY($1::bigint[]) ORDER BY name,id", [approverIds],
  );
  return { mode, options: result.rows };
}

export async function publicApproval(type: TicketType) {
  await ensureSchema();
  return approvalOptions(pool(), type);
}

export function validateApprovalPolicy(value: unknown): ApprovalPolicy {
  if (!value || typeof value !== "object") throw new Error("审批配置无效");
  const { mode, offlineNames, approverIds } = value as Record<string, unknown>;
  if (!isApprovalMode(mode)) throw new Error("请选择有效的审批模式");
  const policy: ApprovalPolicy = { mode, offlineNames: [], approverIds: [] };
  if (mode === "offline") {
    if (!Array.isArray(offlineNames) || !offlineNames.length || offlineNames.length > 1000) throw new Error("请添加 1–1000 位线下审批人");
    policy.offlineNames = offlineNames.map(name => {
      if (typeof name !== "string" || !name.trim() || name.trim().length > 200) throw new Error("审批人姓名须为 1–200 个字符");
      return name.trim();
    });
    if (new Set(policy.offlineNames).size !== policy.offlineNames.length) throw new Error("线下审批人姓名不能重复");
  }
  if (mode === "online") {
    if (!Array.isArray(approverIds) || !approverIds.length || approverIds.length > 1000 || !approverIds.every(isApproverId)) throw new Error("请至少选择一位有效的在线审批人");
    policy.approverIds = [...new Set(approverIds)];
  }
  return policy;
}

export async function saveApprovalPolicy(type: TicketType, raw: unknown) {
  const policy = validateApprovalPolicy(raw);
  await ensureSchema();
  const db = await pool().connect();
  try {
    await db.query("BEGIN");
    await lockApprovalSettings(db);
    if (policy.mode === "online") {
      const { rowCount } = await db.query("SELECT 1 FROM ticket_approvers WHERE enabled AND id=ANY($1::bigint[])", [policy.approverIds]);
      if (rowCount !== policy.approverIds.length) throw new Error("审批账号已停用或不存在，请重新选择");
    }
    await db.query(`INSERT INTO ticket_approval_policies(ticket_type,mode,offline_names,approver_ids) VALUES($1,$2,$3,$4)
      ON CONFLICT(ticket_type) DO UPDATE SET mode=EXCLUDED.mode,offline_names=EXCLUDED.offline_names,approver_ids=EXCLUDED.approver_ids`,
    [type, policy.mode, policy.offlineNames, policy.approverIds]);
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

export async function saveApprover(raw: unknown) {
  if (!raw || typeof raw !== "object") throw new Error("审批账号信息无效");
  const { id, username, name, password, enabled } = raw as Record<string, unknown>;
  const creating = id === undefined;
  if (!creating && !isApproverId(id)) throw new Error("审批账号无效");
  const login = typeof username === "string" ? username.trim().toLowerCase() : "";
  if (creating && !/^[a-z0-9][a-z0-9_.@-]{0,59}$/.test(login)) throw new Error("账号须以字母或数字开头，可使用字母、数字和 _.@-，最多 60 个字符");
  if (typeof name !== "string" || !name.trim() || name.trim().length > 60 || typeof enabled !== "boolean") throw new Error("请填写姓名并选择账号状态");
  if ((creating || password !== undefined) && (typeof password !== "string" || !password.trim() || password.length < APPROVER_PASSWORD_MIN_LENGTH || password.length > APPROVER_PASSWORD_MAX_LENGTH)) {
    throw new Error(`密码须为 ${APPROVER_PASSWORD_MIN_LENGTH}–${APPROVER_PASSWORD_MAX_LENGTH} 个字符`);
  }
  const hash = typeof password === "string" ? await hashApproverPassword(password) : null;
  await ensureSchema();
  const db = await pool().connect();
  try {
    await db.query("BEGIN");
    await lockApprovalSettings(db);
    if (creating) {
      const inserted = await db.query("INSERT INTO ticket_approvers(username,name,password_hash,enabled) VALUES($1,$2,$3,$4) ON CONFLICT(username) DO NOTHING", [login, name.trim(), hash, enabled]);
      if (!inserted.rowCount) throw new Error("该审批账号已存在");
    } else {
      const saved = await db.query("UPDATE ticket_approvers SET name=$1,enabled=$2,password_hash=COALESCE($3,password_hash) WHERE id=$4", [name.trim(), enabled, hash, id]);
      if (!saved.rowCount) throw new Error("审批账号不存在");
      if (!enabled || hash) await db.query("DELETE FROM ticket_approver_sessions WHERE approver_id=$1", [id]);
    }
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}
