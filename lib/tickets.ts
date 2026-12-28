import { randomBytes, randomUUID } from "node:crypto";
import { ensureSchema, pool } from "@/lib/db";
import { latestBatch } from "@/lib/data";
import { defaultTicketType, isTemplateId, isTicketType, MAX_POLARION_APPLICANTS, MAX_TICKET_IMAGES, ticketSupportsImages, ticketTypes, type TicketType, type TicketDetails, type TicketOptions } from "@/lib/ticket-types";
import { publishedTemplate } from "@/lib/ticket-catalog";
import { formValuesSummary, templateSupportsImages, validateFormValues, type TemplateOptionSource } from "@/lib/ticket-template";
import { ticketSettings } from "@/lib/ticket-settings";
import type { TicketImage } from "@/lib/ticket-images";
import { recordAssignment, submissionApproval, validateApprovalSelection, type ApprovalSelection } from "@/lib/ticket-approvals";
import { ticketDisplayStatus } from "@/lib/approval-schema";
import { checkSubmitter } from "@/lib/submitter-rules";
import { enqueueTicketMail } from "@/lib/mail-queue";

export const TICKET_FIELDS = ["所属部门", "状态", "实际使用人", "限额"] as const;
export type TicketField = (typeof TICKET_FIELDS)[number];

export interface TicketItemInput {
  account: string;
  field: TicketField;
  volume: "home" | "data" | null;
  requestedValue: string;
  reason: string;
}

export interface TicketInput {
  type: string;
  applicantName: string;
  employeeId: string;
  items: TicketItemInput[];
  additionalApplicants?: ApplicantInput[];
  details?: TicketDetails;
  website?: string;
  approval?: ApprovalSelection;
  templateVersion?: number;
  formValues?: Record<string, string>;
}

export type ApplicantInput = { applicantName: string; employeeId: string };

function bounded(value: unknown, label: string, max: number): string {
  if (typeof value !== "string") throw new Error(`${label}不能为空`);
  const result = value.trim();
  if (!result || result.length > max) throw new Error(`${label}长度须为 1-${max} 个字符`);
  return result;
}

export function validateTicket(body: unknown): TicketInput {
  if (!body || typeof body !== "object") throw new Error("工单内容无效");
  const source = body as Record<string, unknown>;
  const type = source.type === undefined ? defaultTicketType : source.type;
  if (!isTicketType(type) && !isTemplateId(type)) throw new Error("请选择有效的工单类型");
  const applicantName = bounded(source.applicantName, "申请人姓名", 60);
  const employeeId = bounded(source.employeeId, "工号", 60);
  const website = typeof source.website === "string" ? source.website : "";
  const approval = validateApprovalSelection(source.approval);
  const applicant = { type, applicantName, employeeId, website, ...(approval ? { approval } : {}) };
  if (isTemplateId(type)) {
    if (!Number.isSafeInteger(source.templateVersion) || Number(source.templateVersion) < 1) throw new Error("工单模板版本无效，请刷新页面");
    if (!source.formValues || typeof source.formValues !== "object" || Array.isArray(source.formValues)) throw new Error("请填写工单内容");
    return { ...applicant, items: [], templateVersion: Number(source.templateVersion), formValues: source.formValues as Record<string, string> };
  }
  if (!isTicketType(type)) throw new Error("请选择有效的工单类型");
  const builtinType: TicketType = type;
  if (builtinType !== "polarion-user" && source.additionalApplicants !== undefined) throw new Error("此类工单只填写一位提单人");
  if (!["cluster-resource", "cluster-user-change", "polarion-user", "opinion-access"].includes(builtinType)) {
    if (source.items !== undefined && (!Array.isArray(source.items) || source.items.length)) throw new Error("此类工单仅提交一个申请或问题");
    if (!source.details || typeof source.details !== "object" || Array.isArray(source.details)) throw new Error("请填写工单详情");
    const values = source.details as Record<string, unknown>;
    const details: TicketDetails = {};
    if (builtinType === "cluster-account") {
      if (!Array.isArray(values.applications) || values.applications.length < 1 || values.applications.length > 10) throw new Error("每单须包含 1–10 条账号申请");
      details.applications = values.applications.map((raw, index) => {
        if (!raw || typeof raw !== "object") throw new Error("账号申请事项无效");
        const item = raw as Record<string, unknown>;
        return {
          name: bounded(item.name, `第 ${index + 1} 项姓名`, 60),
          project: bounded(item.project, `第 ${index + 1} 项项目`, 200),
          actualUser: bounded(item.actualUser, `第 ${index + 1} 项实际使用人`, 200),
          purpose: bounded(item.purpose, `第 ${index + 1} 项用途说明`, 1000),
        };
      });
    } else {
      if (values.applications !== undefined) throw new Error("此类工单仅提交一个申请或问题");
      if (builtinType === "polarion-password" || builtinType === "polarion-work") details.project = bounded(values.project, "所在项目", 200);
      else details.account = bounded(values.account, "集群账户名称", 100);
      if (builtinType === "polarion-work") details.category = bounded(values.category, "问题类型", 200);
      if (builtinType === "cluster-adjustment" && !approval) details.approver = bounded(values.approver, "审批人", 200);
      if (builtinType !== "polarion-password") details.description = bounded(values.description, "详细描述", 10000);
    }
    return { ...applicant, items: [], details };
  }
  if (!ticketTypes[builtinType].hasItems) {
    if (source.items !== undefined && (!Array.isArray(source.items) || source.items.length)) throw new Error("此类工单不需要填写资源修改项");
    const extra = source.additionalApplicants;
    if (extra === undefined) return { ...applicant, items: [] };
    if (builtinType !== "polarion-user" || !Array.isArray(extra) || extra.length >= MAX_POLARION_APPLICANTS) throw new Error("Polarion 每单最多申请 " + MAX_POLARION_APPLICANTS + " 人");
    const seen = new Set([employeeId.toLowerCase()]);
    const additionalApplicants = extra.map((raw, index): ApplicantInput => {
      const position = index + 2;
      if (!raw || typeof raw !== "object") throw new Error("第 " + position + " 位申请人信息无效");
      const item = raw as Record<string, unknown>;
      const employee = bounded(item.employeeId, "第 " + position + " 位工号", 60);
      const name = bounded(item.applicantName, "第 " + position + " 位姓名", 60);
      if (seen.has(employee.toLowerCase())) throw new Error("同一张工单不能重复填写工号：" + employee);
      seen.add(employee.toLowerCase());
      return { applicantName: name, employeeId: employee };
    });
    return { ...applicant, items: [], additionalApplicants };
  }
  if (source.additionalApplicants !== undefined) throw new Error("集群资源工单只填写一位申请人");
  if (!Array.isArray(source.items) || source.items.length < 1 || source.items.length > 10) throw new Error("每个工单须包含 1-10 条修改项");
  const items = source.items.map((raw, index) => {
    if (!raw || typeof raw !== "object") throw new Error(`第 ${index + 1} 条修改项无效`);
    const item = raw as Record<string, unknown>;
    const account = bounded(item.account, `第 ${index + 1} 条账号`, 100);
    const field = item.field;
    if (!TICKET_FIELDS.includes(field as TicketField)) throw new Error(`第 ${index + 1} 条字段不允许申请`);
    if (builtinType === "cluster-user-change" && field === "限额") throw new Error("信息变更只支持所属部门、状态和实际使用人");
    const volume = field === "限额" ? item.volume : null;
    if (field === "限额" && volume !== "home" && volume !== "data") throw new Error(`第 ${index + 1} 条限额申请须选择目录`);
    const requestedValue = bounded(item.requestedValue, `第 ${index + 1} 条目标值`, 200);
    if (field === "限额" && !/^\d+(?:\.\d{1,2})?\s*(?:GB|TB)$/i.test(requestedValue)) throw new Error(`第 ${index + 1} 条限额请填写如“2 TB”的值`);
    const reason = bounded(item.reason, `第 ${index + 1} 条原因`, 1000);
    return { account, field: field as TicketField, volume: volume as "home" | "data" | null, requestedValue, reason };
  });
  const seen = new Set<string>();
  for (const item of items) {
    const key = `${item.account}\0${item.field}\0${item.volume || ""}`;
    if (seen.has(key)) throw new Error("同一工单不能重复申请相同账号、字段和目录");
    seen.add(key);
  }
  return { ...applicant, items };
}

async function dynamicOptionLists(): Promise<Record<TemplateOptionSource, string[]>> {
  const [settings, batch] = await Promise.all([ticketSettings(), latestBatch()]);
  const clusterProjects = batch
    ? [...new Set((await pool().query<{ department: string }>("SELECT DISTINCT department FROM user_snapshots WHERE batch_id=$1", [batch.id])).rows.map(row => row.department).filter(Boolean))].sort((a, b) => a.localeCompare(b, "zh-CN"))
    : [];
  return { manual: [], "cluster-projects": clusterProjects, "polarion-projects": settings.options.polarionProjects, "polarion-categories": settings.options.polarionCategories };
}

export async function createTicket(input: TicketInput, ip: string, images: TicketImage[] = []) {
  await ensureSchema();
  if (isTemplateId(input.type)) return createDynamicTicket(input, ip, images);
  if (!isTicketType(input.type)) throw new Error("请选择有效的工单类型");
  const builtinType = input.type;
  if (images.length > MAX_TICKET_IMAGES || (images.length && !ticketSupportsImages(builtinType))) throw new Error("此类工单不支持这些图片附件");
  const requiresCluster = builtinType.startsWith("cluster-");
  const batch = requiresCluster ? await latestBatch() : null;
  if (requiresCluster && !batch) throw new Error("管理员尚未导入用户数据，暂不能提交集群工单");
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    await checkSubmitter(client, input.type, input.employeeId, input.applicantName);
    if (input.type === "cluster-resource") {
      const replacements = new Set(input.items.map(item => item.field === "限额" ? "cluster-adjustment" : "cluster-user-change"));
      for (const type of [...replacements].sort()) await checkSubmitter(client, type, input.employeeId, input.applicantName);
    }
    if (batch) {
      const accounts = [...new Set(input.details?.account ? [input.details.account] : input.items.map((item) => item.account))];
      const found = await client.query("SELECT account FROM user_snapshots WHERE batch_id=$1 AND account=ANY($2::text[])", [batch.id, accounts]);
      if (found.rowCount !== accounts.length) throw new Error("工单中存在不属于最新用户清单的账号");
      if (input.type === "cluster-account") {
        const projects = await client.query<{ department: string }>("SELECT DISTINCT department FROM user_snapshots WHERE batch_id=$1", [batch.id]);
        const allowed = new Set(projects.rows.map(row => row.department).filter(Boolean));
        if (input.details?.applications?.some(item => !allowed.has(item.project))) throw new Error("所选项目已不在最新导入数据中，请刷新页面重新选择");
      }
    }
    const settings = await client.query<{ options: TicketOptions }>("SELECT options FROM ticket_settings WHERE id=1 FOR SHARE");
    const options = settings.rows[0].options;
    if (input.details?.project && !options.polarionProjects.includes(input.details.project)) throw new Error("请选择管理员配置的 Polarion 项目，列表有更新时请刷新页面");
    if (input.details?.category && !options.polarionCategories.includes(input.details.category)) throw new Error("请选择管理员配置的问题类型");
    const { approver: legacyApprover, ...details }: TicketDetails = input.details ?? {};
    const approval = await submissionApproval(client, input.type, input.approval, legacyApprover);
    const id = randomUUID();
    const trackingCode = randomBytes(12).toString("base64url");
    await client.query(
      `INSERT INTO tickets (id,tracking_code,applicant_name,employee_id,submitted_ip,ticket_type,details,approval_state,approval_approver_id,approval_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [id, trackingCode, input.applicantName, input.employeeId, ip, input.type,
        JSON.stringify(approval.state === "offline" ? { ...details, approver: approval.name } : details), approval.state, approval.approverId, approval.name],
    );
    if (approval.approverId) await recordAssignment(client, id, approval.approverId, approval.name);
    if (input.type === "polarion-user") {
      for (const [index, applicant] of (input.additionalApplicants ?? []).entries()) {
        await client.query(
          "INSERT INTO ticket_additional_applicants (ticket_id,position,applicant_name,employee_id) VALUES ($1,$2,$3,$4)",
          [id, index + 2, applicant.applicantName, applicant.employeeId],
        );
      }
    }
    for (let i = 0; i < input.items.length; i++) {
      const item = input.items[i];
      await client.query(
        "INSERT INTO ticket_items (ticket_id,position,account,field,volume,requested_value,reason) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [id, i + 1, item.account, item.field, item.volume, item.requestedValue, item.reason],
      );
    }
    for (const [index, image] of images.entries()) {
      await client.query("INSERT INTO ticket_images (id,ticket_id,position,filename,content_type,data) VALUES ($1,$2,$3,$4,$5,$6)", [
        randomUUID(), id, index + 1, image.filename, image.contentType, image.bytes,
      ]);
    }
    await enqueueTicketMail(client, id, approval.state === "pending" ? "approval" : "processing");
    await client.query("COMMIT");
    return { id, trackingCode };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function createDynamicTicket(input: TicketInput, ip: string, images: TicketImage[]) {
  const published = await publishedTemplate(input.type);
  if (!published) throw new Error("该类型已停止接单");
  if (published.version !== input.templateVersion) throw new Error("工单模板已更新，请刷新页面后重试");
  const supportsImages = templateSupportsImages(published.snapshot);
  if (images.length > MAX_TICKET_IMAGES || (images.length && !supportsImages)) throw new Error("此类工单不支持这些图片附件");
  const imageField = published.snapshot.fields.find(field => field.type === "images");
  if (imageField?.required && !images.length) throw new Error("请上传图片附件");
  const formValues = validateFormValues(published.snapshot, input.formValues ?? {}, await dynamicOptionLists());
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    await checkSubmitter(client, input.type, input.employeeId, input.applicantName);
    const approval = await submissionApproval(client, input.type, input.approval);
    const id = randomUUID();
    const trackingCode = randomBytes(12).toString("base64url");
    await client.query(
      `INSERT INTO tickets (id,tracking_code,applicant_name,employee_id,submitted_ip,ticket_type,details,approval_state,approval_approver_id,approval_name,template_id,template_version,form_values)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb)`,
      [id, trackingCode, input.applicantName, input.employeeId, ip, input.type,
        JSON.stringify({ description: formValuesSummary(published.snapshot, formValues), category: published.category.label }),
        approval.state, approval.approverId, approval.name, input.type, published.version, JSON.stringify(formValues)],
    );
    if (approval.approverId) await recordAssignment(client, id, approval.approverId, approval.name);
    for (const [index, image] of images.entries()) {
      await client.query("INSERT INTO ticket_images (id,ticket_id,position,filename,content_type,data) VALUES ($1,$2,$3,$4,$5,$6)", [
        randomUUID(), id, index + 1, image.filename, image.contentType, image.bytes,
      ]);
    }
    await enqueueTicketMail(client, id, approval.state === "pending" ? "approval" : "processing");
    await client.query("COMMIT");
    return { id, trackingCode };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function lookupTicket(trackingCode: string, employeeId: string, type: string = defaultTicketType) {
  await ensureSchema();
  const result = await pool().query(
    `SELECT t.id,t.ticket_type,${ticketDisplayStatus} AS status,t.created_at,t.updated_at,t.admin_note,
     CASE WHEN t.approval_state='none' AND t.ticket_type='cluster-adjustment' AND t.details->>'approver'<>'' THEN 'offline' ELSE t.approval_state END AS approval_state,
     t.approval_note,t.approval_decided_at,
     CASE WHEN t.status='已处理' THEN k.code END AS access_key,
     CASE WHEN t.status='已处理' THEN k.total_uses END AS total_uses,
     CASE WHEN t.status='已处理' THEN k.total_uses-k.used_uses END AS remaining,
     k.expires_at AS key_expires_at,
     CASE WHEN k.expires_at<=now() THEN '已过期' WHEN NOT k.enabled THEN '已禁用' ELSE '已激活' END AS key_state
     FROM tickets t LEFT JOIN opinion_keys k ON k.ticket_id=t.id
     WHERE t.tracking_code=$1 AND t.employee_id=$2 AND t.ticket_type=$3`,
    [trackingCode.trim(), employeeId.trim(), type],
  );
  return result.rows[0] ?? null;
}

export const TICKET_SUMMARY_PAGE_SIZE = 20;

export type TicketSummary = {
  created_at: Date;
  ticket_type: string;
  status: string;
};

export type TicketLookupQuery =
  | { mode: "list"; employeeId: string; type: string; page: number }
  | { mode: "ticket"; employeeId: string; type: string; trackingCode: string };

export function ticketSummaryOffset(page: number): number {
  if (!Number.isInteger(page) || page < 1) throw new Error("页码无效");
  const offset = (page - 1) * TICKET_SUMMARY_PAGE_SIZE;
  if (!Number.isSafeInteger(offset)) throw new Error("页码无效");
  return offset;
}

export function parseTicketLookup(body: unknown): TicketLookupQuery {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("工号必填");
  const source = body as Record<string, unknown>;
  if (typeof source.employeeId !== "string") throw new Error("工号必填");
  const employeeId = source.employeeId.trim();
  if (!employeeId) throw new Error("工号必填");
  if (employeeId.length > 60) throw new Error("请输入有效的工号");
  const type = source.type === undefined ? defaultTicketType : source.type;
  if (!isTicketType(type) && !isTemplateId(type)) throw new Error("请选择有效的工单类型");
  if (source.trackingCode !== undefined && typeof source.trackingCode !== "string") throw new Error("请输入有效的查询编号");
  const trackingCode = typeof source.trackingCode === "string" ? source.trackingCode.trim() : "";
  if (!trackingCode) {
    const page = source.page === undefined ? 1 : source.page;
    if (typeof page !== "number") throw new Error("页码无效");
    ticketSummaryOffset(page);
    return { mode: "list", employeeId, type, page };
  }
  if (trackingCode.length > 100) throw new Error("请输入有效的查询编号");
  return { mode: "ticket", employeeId, type, trackingCode };
}

export async function listTicketSummaries(employeeId: string, type: string, page: number) {
  await ensureSchema();
  const offset = ticketSummaryOffset(page);
  const result = await pool().query<TicketSummary>(
    `SELECT t.created_at, t.ticket_type, ${ticketDisplayStatus} AS status
     FROM tickets t
     WHERE t.employee_id = $1 AND t.ticket_type = $2
     ORDER BY t.created_at DESC, t.id DESC
     LIMIT $3 OFFSET $4`,
    [employeeId, type, TICKET_SUMMARY_PAGE_SIZE + 1, offset],
  );
  const hasNext = result.rows.length > TICKET_SUMMARY_PAGE_SIZE;
  const rows = result.rows.slice(0, TICKET_SUMMARY_PAGE_SIZE).map((row) => ({
    created_at: row.created_at,
    ticket_type: row.ticket_type,
    status: row.status,
  }));
  return { rows, page, hasNext };
}

export async function executeTicketLookup(body: unknown): Promise<{ status: number; body: unknown; headers?: Record<string, string> }> {
  const query = parseTicketLookup(body);
  if (query.mode === "list") {
    return { status: 200, body: await listTicketSummaries(query.employeeId, query.type, query.page), headers: { "Cache-Control": "no-store" } };
  }
  const ticket = await lookupTicket(query.trackingCode, query.employeeId, query.type);
  if (!ticket) return { status: 404, body: { error: "未找到对应工单，请核对类型、查询编号和工号" } };
  return { status: 200, body: ticket };
}
