import type { PoolClient } from "pg";
import { approvalOptions, lockApprovalSettings } from "@/lib/approval-settings";
import { approverSession } from "@/lib/approver-auth";
import { isApprovalMode, isApproverId, type ApprovalEvent, type ApprovalMode, type ApprovalState, type PublicApproval } from "@/lib/approval-types";
import { ensureSchema, pool } from "@/lib/db";
import type { TicketType } from "@/lib/ticket-types";
import { enqueueTicketMail, invalidateApprovalMail } from "@/lib/mail-queue";

export type ApprovalSelection = { mode: ApprovalMode; value: string };

export function validateApprovalSelection(raw: unknown): ApprovalSelection | undefined {
  if (raw === undefined) return undefined;
  if (!raw || typeof raw !== "object") throw new Error("审批人选项无效");
  const { mode, value } = raw as Record<string, unknown>;
  if (!isApprovalMode(mode) || typeof value !== "string" || value.length > 200) throw new Error("审批人选项无效");
  return { mode, value: value.trim() };
}

export function resolveApproval(approval: PublicApproval, selection?: ApprovalSelection, legacyName?: string) {
  if (selection && selection.mode !== approval.mode) throw new Error("工单审批设置已变更，请刷新页面后重试");
  if (approval.mode === "none") return { state: "none" as const, approverId: null, name: "" };
  if (!approval.options.length) throw new Error("当前没有可用审批人，请联系管理员");
  const value = selection?.value ?? (approval.mode === "offline" ? legacyName : undefined);
  if (!value) throw new Error("请选择一位审批人");
  const selected = approval.options.find(option => option.value === value);
  if (!selected) throw new Error("请选择有效的审批人，选项变更后请刷新页面");
  return approval.mode === "online"
    ? { state: "pending" as const, approverId: selected.value, name: selected.name }
    : { state: "offline" as const, approverId: null, name: selected.name };
}

async function addEvent(db: PoolClient, input: {
  ticketId: string; action: ApprovalEvent["action"]; approverId: string; name: string; adminId?: string; actor?: string; note?: string;
}) {
  await db.query(`INSERT INTO ticket_approval_history(ticket_id,action,approver_id,approver_name,actor_admin_id,actor_name,note)
    VALUES($1,$2,$3,$4,$5,$6,$7)`, [input.ticketId, input.action, input.approverId, input.name, input.adminId ?? null, input.actor ?? "", input.note ?? ""]);
}

export async function submissionApproval(db: PoolClient, type: TicketType, selection?: ApprovalSelection, legacyName?: string) {
  await lockApprovalSettings(db, true);
  return resolveApproval(await approvalOptions(db, type), selection, legacyName);
}

export async function recordAssignment(db: PoolClient, id: string, approverId: string, name: string) {
  await addEvent(db, { ticketId: id, action: "assigned", approverId, name });
}

type ApprovalResult = "approved" | "rejected";

export function parseApprovalDecision(raw: unknown) {
  if (!raw || typeof raw !== "object") throw new Error("审批决定无效");
  const { action, note } = raw as Record<string, unknown>;
  if ((action !== "approved" && action !== "rejected") || typeof note !== "string" || note.trim().length > 2000) throw new Error("请选择审批结果，意见最多 2000 字");
  if (action === "rejected" && !note.trim()) throw new Error("请填写驳回原因");
  return { action: action as ApprovalResult, note: note.trim() };
}

export async function decideApproval(ticketId: string, token: string | undefined, decision: { action: ApprovalResult; note: string }) {
  await ensureSchema();
  const db = await pool().connect();
  try {
    await db.query("BEGIN");
    const approver = await approverSession(token, db);
    if (!approver) { await db.query("ROLLBACK"); return "unauthorized"; }
    const record = (await db.query<{ approval_state: ApprovalState; approval_name: string }>(
      "SELECT approval_state,approval_name FROM tickets WHERE id=$1 AND approval_approver_id=$2 FOR UPDATE", [ticketId, approver.id],
    )).rows[0];
    if (!record) { await db.query("ROLLBACK"); return "not-found"; }
    if (record.approval_state !== "pending") { await db.query("ROLLBACK"); return "conflict"; }
    const { action, note } = decision;
    await db.query("UPDATE tickets SET approval_state=$1,approval_note=$2,approval_decided_at=now(),updated_at=now() WHERE id=$3", [action, note, ticketId]);
    await addEvent(db, { ticketId, action, approverId: approver.id, name: record.approval_name, actor: approver.name, note });
    await invalidateApprovalMail(db, ticketId);
    if (action === "approved") await enqueueTicketMail(db, ticketId, "processing");
    await db.query("COMMIT");
    return "ok";
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

export async function reassignApproval(ticketId: string, approverId: unknown, admin: { id: string; username: string }) {
  if (!isApproverId(approverId)) throw new Error("请选择新的审批人");
  await ensureSchema();
  const db = await pool().connect();
  try {
    await db.query("BEGIN");
    await lockApprovalSettings(db, true);
    const approver = (await db.query<{ name: string }>("SELECT name FROM ticket_approvers WHERE id=$1 AND enabled", [approverId])).rows[0];
    if (!approver) throw new Error("请选择启用的审批账号");
    const updated = await db.query(`UPDATE tickets SET approval_approver_id=$1,approval_name=$2,updated_at=now()
      WHERE id=$3 AND approval_state='pending' AND approval_approver_id<>$1`, [approverId, approver.name, ticketId]);
    if (!updated.rowCount) throw new Error("该工单不再待审批，或已分配给此审批人");
    await addEvent(db, { ticketId, action: "reassigned", approverId, name: approver.name, adminId: admin.id, actor: admin.username });
    await invalidateApprovalMail(db, ticketId);
    await enqueueTicketMail(db, ticketId, "approval");
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

export async function approvalHistory(ticketId: string) {
  await ensureSchema();
  const result = await pool().query<ApprovalEvent>(`SELECT id::text,action,approver_name,actor_name,note,created_at
    FROM ticket_approval_history WHERE ticket_id=$1 ORDER BY id`, [ticketId]);
  return result.rows;
}

export async function assignedApprovals(approverId: string, pending: boolean, requestedPage: number) {
  await ensureSchema();
  const pageSize = 20;
  const where = "approval_approver_id=$1 AND approval_state=ANY($2::text[])";
  const values = [approverId, pending ? ["pending"] : ["approved", "rejected"]];
  const { rows: [{ total }] } = await pool().query<{ total: number }>(`SELECT count(*)::int AS total FROM tickets WHERE ${where}`, values);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pages, requestedPage);
  const { rows } = await pool().query<{ id: string; ticket_type: TicketType; applicant_name: string; created_at: Date; approval_state: ApprovalState }>(
    `SELECT id,ticket_type,applicant_name,created_at,approval_state FROM tickets WHERE ${where}
     ORDER BY ${pending ? "created_at" : "approval_decided_at"} DESC,id DESC LIMIT $3 OFFSET $4`,
    [...values, pageSize, (page - 1) * pageSize],
  );
  return { rows, page, pages };
}
