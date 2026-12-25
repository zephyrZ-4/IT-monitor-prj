import { approverAccounts } from "@/lib/approval-settings";
import { isApproverId } from "@/lib/approval-types";
import { ensureSchema, pool } from "@/lib/db";
import { defaultMailTemplates, validateMailTemplate, type MailEvent, type MailTemplate } from "@/lib/mail-types";
import { isOaId, mailBaseUrl, type OaRecipient } from "@/lib/oa-mail";
import { encryptPat } from "@/lib/polarion-secret";
import { mailSettings } from "@/lib/mail-sender";
type MailRule = { ticket_type: string; enabled: boolean; recipient_ids: string[] };

function ids(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 100 || !value.every(isOaId)) throw new Error("请从已确认的 OA 收件人中选择，最多 100 人");
  return [...new Set(value)];
}

async function verifyRecipients(selected: string[]) {
  const found = await pool().query("SELECT oa_id FROM oa_mail_recipients WHERE oa_id=ANY($1::text[])", [selected]);
  if (found.rowCount !== selected.length) throw new Error("收件人未保存，请重新选择");
}

export async function mailConfiguration() {
  await ensureSchema();
  const db = pool();
  const [sender, recipients, rules, templates, accounts, bindings] = await Promise.all([
    mailSettings(db), db.query<OaRecipient>("SELECT oa_id AS id,name,department FROM oa_mail_recipients ORDER BY name,oa_id"),
    db.query<MailRule>("SELECT ticket_type,enabled,recipient_ids FROM oa_mail_rules"),
    db.query<MailTemplate & { event: MailEvent }>("SELECT event,subject,body FROM oa_mail_templates"),
    approverAccounts(), db.query<{ approver_id: string; oa_id: string }>("SELECT approver_id::text,oa_id FROM oa_mail_approver_bindings"),
  ]);
  return {
    sender: { oaUrl: sender.oa_url, platformUrl: sender.platform_url, username: sender.username, hasPassword: Boolean(sender.password_encrypted), defaultRecipients: sender.default_recipients },
    recipients: recipients.rows, rules: rules.rows, templates: { ...defaultMailTemplates, ...Object.fromEntries(templates.rows.map(({ event, subject, body }) => [event, { subject, body }])) },
    accounts, bindings: bindings.rows,
  };
}

export async function saveMailSender(value: unknown) {
  const raw = value as Record<string, unknown> | null;
  if (!raw) throw new Error("发件设置无效");
  const oaUrl = mailBaseUrl(raw.oaUrl, "OA 地址"), platformUrl = mailBaseUrl(raw.platformUrl, "平台访问地址");
  const username = typeof raw.username === "string" ? raw.username.trim() : "";
  const password = typeof raw.password === "string" ? raw.password : "";
  const defaults = ids(raw.defaultRecipients);
  if (!oaUrl || !platformUrl || !username || username.length > 120 || password.length > 400) throw new Error("请填写 OA 地址、平台访问地址和有效的发件账号");
  await ensureSchema();
  await verifyRecipients(defaults);
  let encrypted: string | null = null;
  if (password) {
    try { encrypted = encryptPat(password); }
    catch { throw new Error("服务器缺少有效的配置加密密钥，请设置 POLARION_SETTINGS_KEY"); }
  }
  const updated = await pool().query(`UPDATE oa_mail_settings SET oa_url=$1,platform_url=$2,username=$3,
      password_encrypted=COALESCE($4,password_encrypted),default_recipients=$5,version=version+1
    WHERE id=1 AND ($4::text IS NOT NULL OR (password_encrypted<>'' AND oa_url=$1 AND username=$3))`, [oaUrl, platformUrl, username, encrypted, defaults]);
  if (!updated.rowCount) throw new Error("首次设置或更换 OA 地址、账号时，请重新填写密码");
}

export async function saveMailRecipient(value: unknown) {
  const raw = value as Partial<OaRecipient> | null;
  const name = typeof raw?.name === "string" ? raw.name.trim() : "";
  const department = typeof raw?.department === "string" ? raw.department.trim() : "";
  if (!isOaId(raw?.id) || !name || name.length > 200 || department.length > 200) throw new Error("请选择有效的 OA 收件人");
  await ensureSchema();
  await pool().query(`INSERT INTO oa_mail_recipients(oa_id,name,department) VALUES($1,$2,$3)
    ON CONFLICT(oa_id) DO UPDATE SET name=EXCLUDED.name,department=EXCLUDED.department`, [raw.id, name, department]);
}

export async function removeMailRecipient(value: unknown) {
  if (!isOaId(value)) throw new Error("收件人无效");
  await ensureSchema();
  const result = await pool().query(`DELETE FROM oa_mail_recipients r WHERE oa_id=$1
    AND NOT EXISTS(SELECT 1 FROM oa_mail_settings s WHERE r.oa_id=ANY(s.default_recipients))
    AND NOT EXISTS(SELECT 1 FROM oa_mail_rules m WHERE r.oa_id=ANY(m.recipient_ids))
    AND NOT EXISTS(SELECT 1 FROM oa_mail_approver_bindings b WHERE b.oa_id=r.oa_id)
    AND NOT EXISTS(SELECT 1 FROM oa_mail_queue q WHERE q.oa_id=r.oa_id)`, [value]);
  if (!result.rowCount) throw new Error("收件人仍被规则、绑定或发送记录引用，或已不存在");
}

export async function saveMailBinding(approverId: unknown, oaId: unknown) {
  if (!isApproverId(approverId) || (oaId !== "" && !isOaId(oaId))) throw new Error("审批人绑定无效");
  await ensureSchema();
  const db = pool();
  if (oaId === "") {
    await db.query("DELETE FROM oa_mail_approver_bindings WHERE approver_id=$1", [approverId]);
  } else {
    await verifyRecipients([oaId as string]);
    const result = await db.query(`INSERT INTO oa_mail_approver_bindings(approver_id,oa_id)
      SELECT id,$2 FROM ticket_approvers WHERE id=$1 ON CONFLICT(approver_id) DO UPDATE SET oa_id=EXCLUDED.oa_id`, [approverId, oaId]);
    if (!result.rowCount) throw new Error("审批账号不存在");
  }
}

export async function assertMailRule(value: unknown) {
  const input = value as { enabled?: unknown; recipients?: unknown } | null;
  if (!input || typeof input.enabled !== "boolean") throw new Error("通知规则无效");
  const selected = ids(input.recipients);
  await ensureSchema();
  const config = await mailSettings();
  if (input.enabled && (!config.oa_url || !config.platform_url || !config.password_encrypted)) throw new Error("请先保存发件设置");
  if (input.enabled && !selected.length && !config.default_recipients.length) throw new Error("请指定收件人或在发件设置中添加默认收件人");
  await verifyRecipients(selected);
  return { enabled: input.enabled, recipients: selected };
}

export async function saveMailRule(type: string, value: unknown) {
  const rule = await assertMailRule(value);
  await pool().query(`INSERT INTO oa_mail_rules(ticket_type,enabled,recipient_ids) VALUES($1,$2,$3)
    ON CONFLICT(ticket_type) DO UPDATE SET enabled=EXCLUDED.enabled,recipient_ids=EXCLUDED.recipient_ids`, [type, rule.enabled, rule.recipients]);
}

export async function saveMailTemplate(event: MailEvent, value: unknown) {
  const { subject, body } = validateMailTemplate(value);
  await ensureSchema();
  await pool().query(`INSERT INTO oa_mail_templates(event,subject,body) VALUES($1,$2,$3)
    ON CONFLICT(event) DO UPDATE SET subject=EXCLUDED.subject,body=EXCLUDED.body`, [event, subject, body]);
}
