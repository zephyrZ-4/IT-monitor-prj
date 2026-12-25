import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { ensureSchema, pool } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { defaultMailTemplates, mailEvents, mailHtml, renderMailTemplate, type MailEvent, type MailState } from "@/lib/mail-types";
import { mailSender } from "@/lib/mail-sender";
import { OaMailClient, OaMailError } from "@/lib/oa-mail";
import { ticketTypeLabel } from "@/lib/ticket-types";
import { ticketTypeLabels } from "@/lib/ticket-catalog";

export async function enqueueTicketMail(db: PoolClient, ticketId: string, event: MailEvent) {
  const { rows: [ticket] } = await db.query<{
    ticket_type: string; created_at: Date; approval_approver_id: string | null; approval_name: string;
    platform_url: string; recipient_ids: string[]; subject: string | null; body: string | null;
  }>(`SELECT t.ticket_type,t.created_at,t.approval_approver_id::text,t.approval_name,s.platform_url,m.subject,m.body,
      CASE WHEN cardinality(r.recipient_ids)>0 THEN r.recipient_ids ELSE s.default_recipients END AS recipient_ids
    FROM tickets t JOIN oa_mail_rules r ON r.ticket_type=t.ticket_type AND r.enabled
    JOIN oa_mail_settings s ON s.id=1 LEFT JOIN oa_mail_templates m ON m.event=$2 WHERE t.id=$1`, [ticketId, event]);
  if (!ticket) return;
  const url = ticket.platform_url + (event === "approval" ? `/approvals/${ticketId}` : `/admin/tickets/${ticketId}`);
  const message = renderMailTemplate(ticket.subject !== null && ticket.body !== null ? { subject: ticket.subject, body: ticket.body } : defaultMailTemplates[event], {
    工单类型: ticketTypeLabel(ticket.ticket_type, await ticketTypeLabels()), 状态: mailEvents[event], 提交时间: formatDate(ticket.created_at), 处理链接: url,
  });
  if (event === "approval") {
    await db.query(`INSERT INTO oa_mail_queue(ticket_id,event,approver_id,oa_id,recipient_name,subject,body)
      SELECT $1,$2,$3,b.oa_id,COALESCE(r.name,$4),$5,$6
      FROM (SELECT $3::bigint AS approver_id) x LEFT JOIN oa_mail_approver_bindings b USING(approver_id)
      LEFT JOIN oa_mail_recipients r ON r.oa_id=b.oa_id`,
    [ticketId, event, ticket.approval_approver_id, ticket.approval_name, message.subject, message.body]);
  } else {
    const queued = await db.query(`INSERT INTO oa_mail_queue(ticket_id,event,oa_id,recipient_name,subject,body)
      SELECT $1,$2,oa_id,name,$3,$4 FROM oa_mail_recipients WHERE oa_id=ANY($5::text[])`,
    [ticketId, event, message.subject, message.body, ticket.recipient_ids]);
    if (!queued.rowCount) await db.query(`INSERT INTO oa_mail_queue(ticket_id,event,subject,body,state,error)
      VALUES($1,$2,$3,$4,'failed','没有配置可用的管理人员收件人')`, [ticketId, event, message.subject, message.body]);
  }
}

export async function invalidateApprovalMail(db: PoolClient, ticketId: string) {
  await db.query(`UPDATE oa_mail_queue SET state='skipped',error='工单已完成审批或已改派',lease_token=NULL,lease_until=NULL,updated_at=now()
    WHERE ticket_id=$1 AND event='approval' AND state IN ('queued','failed','preparing')`, [ticketId]);
}

export type MailRecord = {
  id: string; ticket_id: string; ticket_type: string; event: MailEvent; recipient_name: string; subject: string;
  state: MailState; error: string; oa_mail_id: string; attempts: number; created_at: Date; updated_at: Date;
};

export const MAIL_RECORD_PAGE_SIZE = 25;

export async function mailRecords(page: number) {
  await ensureSchema();
  const records = await pool().query<MailRecord>(`SELECT q.id::text,q.ticket_id,t.ticket_type,q.event,q.recipient_name,q.subject,
    q.state,q.error,q.oa_mail_id,q.attempts,q.created_at,q.updated_at
    FROM oa_mail_queue q JOIN tickets t ON t.id=q.ticket_id ORDER BY q.id DESC LIMIT $1 OFFSET $2`,
  [MAIL_RECORD_PAGE_SIZE + 1, (page - 1) * MAIL_RECORD_PAGE_SIZE]);
  return { rows: records.rows.slice(0, MAIL_RECORD_PAGE_SIZE), hasNext: records.rows.length > MAIL_RECORD_PAGE_SIZE };
}

export async function retryMail(id: string, confirmed: boolean) {
  await ensureSchema();
  const result = await pool().query(`UPDATE oa_mail_queue SET state='queued',attempts=0,error='',next_attempt_at=now(),updated_at=now()
    WHERE id=$1 AND (state='failed' OR (state='uncertain' AND $2))`, [id, confirmed]);
  if (!result.rowCount) throw new Error("该记录不可补发，发送结果待核实时请先检查 OA 已发送记录");
}

type Claimed = { id: string; event: MailEvent; subject: string; body: string; attempts: number; lease_token: string };

async function claim(): Promise<Claimed | undefined> {
  const db = pool();
  await db.query(`UPDATE oa_mail_queue SET state=CASE WHEN state='sending' THEN 'uncertain'
      WHEN attempts>=3 THEN 'failed' ELSE 'queued' END,
    error=CASE WHEN state='sending' THEN '发送过程被中断，结果待核实' ELSE '连接过程被中断' END,
    lease_until=NULL,lease_token=NULL,next_attempt_at=now(),updated_at=now()
    WHERE state IN ('preparing','sending') AND lease_until<=now()`);
  const result = await db.query<Claimed>(`WITH next_job AS (
      SELECT id FROM oa_mail_queue WHERE state='queued' AND next_attempt_at<=now()
      ORDER BY next_attempt_at,id LIMIT 1 FOR UPDATE SKIP LOCKED
    ) UPDATE oa_mail_queue q SET state='preparing',attempts=q.attempts+1,lease_until=now()+interval '3 minutes',lease_token=$1,updated_at=now()
      FROM next_job WHERE q.id=next_job.id
      RETURNING q.id::text,q.event,q.subject,q.body,q.attempts,q.lease_token`, [randomUUID()]);
  return result.rows[0];
}

async function finish(job: Claimed, state: MailState, error = "", mailId = "") {
  await pool().query(`UPDATE oa_mail_queue SET state=$3,error=$4,oa_mail_id=$5,lease_until=NULL,lease_token=NULL,updated_at=now(),
    next_attempt_at=now()+make_interval(secs=>30*$6::int) WHERE id=$1 AND lease_token=$2`, [job.id, job.lease_token, state, error, mailId, job.attempts]);
}

const stillRelevant = `r.enabled AND CASE WHEN q.event='approval' THEN t.approval_state='pending' AND t.approval_approver_id=q.approver_id
    ELSE t.approval_state IN ('none','offline','approved') AND t.status='待处理' END`;

let clientCache: { version: number; client: OaMailClient } | undefined;

export async function processOneMail() {
  await ensureSchema();
  const job = await claim();
  if (!job) return false;
  const db = pool();
  try {
    const { rows: [recipient] } = await db.query<{ id: string | null; name: string | null }>(`SELECT rec.oa_id AS id,rec.name
      FROM oa_mail_queue q JOIN tickets t ON q.ticket_id=t.id JOIN oa_mail_rules r ON r.ticket_type=t.ticket_type
      LEFT JOIN oa_mail_settings s ON s.id=1
      LEFT JOIN oa_mail_approver_bindings b ON b.approver_id=q.approver_id
      LEFT JOIN oa_mail_recipients rec ON rec.oa_id=CASE WHEN q.event='approval' THEN b.oa_id ELSE
        COALESCE(q.oa_id,CASE WHEN cardinality(r.recipient_ids)=1 THEN r.recipient_ids[1]
          WHEN cardinality(r.recipient_ids)=0 AND cardinality(s.default_recipients)=1 THEN s.default_recipients[1] END) END
      WHERE q.id=$1 AND q.lease_token=$2 AND ${stillRelevant}`, [job.id, job.lease_token]);
    if (!recipient) { await finish(job, "skipped", "工单已流转或通知规则已停用"); return true; }
    if (!recipient.id) throw new OaMailError(job.event === "approval" ? "审批账号未绑定 OA 收件人" : "未指定可用的管理人员收件人");
    const sender = await mailSender();
    if (clientCache?.version !== sender.version) clientCache = { version: sender.version, client: new OaMailClient(sender) };
    const client = clientCache.client;
    const prepared = await client.prepare();
    const sending = await db.query(`UPDATE oa_mail_queue q SET state='sending',oa_id=$3,recipient_name=$4,lease_until=now()+interval '1 minute',updated_at=now()
      FROM tickets t JOIN oa_mail_rules r ON r.ticket_type=t.ticket_type WHERE q.ticket_id=t.id AND q.id=$1 AND q.lease_token=$2
      AND ${stillRelevant} AND (q.event <> 'approval' OR EXISTS(SELECT 1 FROM oa_mail_approver_bindings b WHERE b.approver_id=q.approver_id AND b.oa_id=$3))`,
    [job.id, job.lease_token, recipient.id, recipient.name]);
    if (!sending.rowCount) { await finish(job, "skipped", "工单已流转或收件人配置已变更"); return true; }
    const mailId = await client.send(prepared, recipient.id, job.subject, mailHtml(job.body));
    await finish(job, "sent", "", mailId);
  } catch (error) {
    if (!(error instanceof OaMailError)) throw error; // A lost DB connection after sending is recovered as uncertain by the lease.
    const state = error.outcome === "uncertain" ? "uncertain" : error.outcome === "retry" && job.attempts < 3 ? "queued" : "failed";
    await finish(job, state, error.message);
  }
  return true;
}
