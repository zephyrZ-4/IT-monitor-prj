import { randomBytes } from "node:crypto";
import { isApprovalMode, type ApprovalPolicy } from "@/lib/approval-types";
import { validateSubmitterRule, type SubmitterRule } from "@/lib/submitter-rule";

export const TEMPLATE_FIELD_TYPES = ["text", "textarea", "select", "images"] as const;
export type TemplateFieldType = (typeof TEMPLATE_FIELD_TYPES)[number];
export type TemplateOptionSource = "manual" | "cluster-projects" | "polarion-projects" | "polarion-categories";

export type TemplateField = {
  id: string;
  type: TemplateFieldType;
  label: string;
  required: boolean;
  options: string[];
  optionSource: TemplateOptionSource;
};

export type TemplateMailRule = { enabled: boolean; recipientIds: string[] };

export type TemplateDraft = {
  fields: TemplateField[];
  approval: ApprovalPolicy;
  submitter: SubmitterRule;
  mail: TemplateMailRule;
};

export type TemplateSnapshot = TemplateDraft & { name: string; categoryId: string };

const fieldId = /^fld_[a-z0-9]{8,16}$/;

export function newFieldId() {
  return "fld_" + randomBytes(6).toString("hex");
}

export function newTemplateId() {
  return "tpl_" + randomBytes(6).toString("hex");
}

export function newCategoryId() {
  return "cat_" + randomBytes(6).toString("hex");
}

export function emptyTemplateDraft(): TemplateDraft {
  return {
    fields: [{ id: newFieldId(), type: "textarea", label: "申请说明", required: true, options: [], optionSource: "manual" }],
    approval: { mode: "none", offlineNames: [], approverIds: [] },
    submitter: { restricted: false, people: [] },
    mail: { enabled: false, recipientIds: [] },
  };
}

function text(value: unknown, label: string, max: number) {
  if (typeof value !== "string") throw new Error(`请填写${label}`);
  const result = value.trim();
  if (!result || result.length > max) throw new Error(`${label}长度须为 1-${max} 个字符`);
  return result;
}

export function validateTemplateDraft(value: unknown): TemplateDraft {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("工单模板无效");
  const source = value as Record<string, unknown>;
  if (!Array.isArray(source.fields) || source.fields.length < 1 || source.fields.length > 30) throw new Error("请配置 1-30 个表单字段");
  const ids = new Set<string>();
  const fields = source.fields.map((raw, index) => {
    if (!raw || typeof raw !== "object") throw new Error(`第 ${index + 1} 个字段无效`);
    const field = raw as Record<string, unknown>;
    const id = typeof field.id === "string" && fieldId.test(field.id) ? field.id : newFieldId();
    if (ids.has(id)) throw new Error("表单字段标识不能重复");
    ids.add(id);
    if (!TEMPLATE_FIELD_TYPES.includes(field.type as TemplateFieldType)) throw new Error(`第 ${index + 1} 个字段类型无效`);
    const type = field.type as TemplateFieldType;
    const optionSource = (["manual", "cluster-projects", "polarion-projects", "polarion-categories"] as const).includes(field.optionSource as TemplateOptionSource)
      ? field.optionSource as TemplateOptionSource : "manual";
    const options = type === "select" && optionSource === "manual"
      ? (Array.isArray(field.options) ? field.options : []).map((item, optionIndex) => text(item, `第 ${index + 1} 个字段第 ${optionIndex + 1} 个选项`, 200))
      : [];
    if (type === "select" && optionSource === "manual" && (!options.length || options.length > 200)) throw new Error(`第 ${index + 1} 个下拉字段须配置 1-200 个选项`);
    if (new Set(options).size !== options.length) throw new Error(`第 ${index + 1} 个下拉字段选项不能重复`);
    return { id, type, label: text(field.label, `第 ${index + 1} 个字段名称`, 40), required: field.required !== false, options, optionSource: type === "select" ? optionSource : "manual" };
  });
  if (fields.filter(field => field.type === "images").length > 1) throw new Error("每张工单最多配置一个图片附件字段");
  const approvalSource = source.approval && typeof source.approval === "object" ? source.approval as Record<string, unknown> : { mode: "none" };
  if (!isApprovalMode(approvalSource.mode)) throw new Error("请选择有效的审批模式");
  const approval: ApprovalPolicy = { mode: approvalSource.mode, offlineNames: [], approverIds: [] };
  if (approval.mode === "offline") {
    if (!Array.isArray(approvalSource.offlineNames) || !approvalSource.offlineNames.length) throw new Error("请添加线下审批人");
    approval.offlineNames = approvalSource.offlineNames.map(name => text(name, "审批人姓名", 200));
  }
  if (approval.mode === "online") {
    if (!Array.isArray(approvalSource.approverIds) || !approvalSource.approverIds.length) throw new Error("请至少选择一位在线审批人");
    approval.approverIds = approvalSource.approverIds.map(id => {
      if (typeof id !== "string" || !/^\d+$/.test(id)) throw new Error("请选择有效的在线审批人");
      return id;
    });
  }
  const mailSource = source.mail && typeof source.mail === "object" ? source.mail as Record<string, unknown> : { enabled: false, recipientIds: [] };
  if (typeof mailSource.enabled !== "boolean") throw new Error("邮件通知设置无效");
  const recipientIds = Array.isArray(mailSource.recipientIds) ? mailSource.recipientIds.filter((id): id is string => typeof id === "string") : [];
  return {
    fields,
    approval,
    submitter: validateSubmitterRule(source.submitter ?? { restricted: false, people: [] }),
    mail: { enabled: mailSource.enabled, recipientIds },
  };
}

export function templateSupportsImages(draft: Pick<TemplateDraft, "fields">) {
  return draft.fields.some(field => field.type === "images");
}

export function validateFormValues(draft: TemplateDraft, values: unknown, lists: Record<TemplateOptionSource, string[]>) {
  if (!values || typeof values !== "object" || Array.isArray(values)) throw new Error("请填写工单内容");
  const source = values as Record<string, unknown>;
  const result: Record<string, string> = {};
  for (const field of draft.fields) {
    if (field.type === "images") continue;
    const raw = source[field.id];
    const value = typeof raw === "string" ? raw.trim() : "";
    if (!value) {
      if (field.required) throw new Error(`请填写${field.label}`);
      result[field.id] = "";
      continue;
    }
    const max = field.type === "textarea" ? 10000 : 200;
    if (value.length > max) throw new Error(`${field.label}长度须不超过 ${max} 个字符`);
    if (field.type === "select") {
      const options = field.optionSource === "manual" ? field.options : lists[field.optionSource];
      if (!options.includes(value)) throw new Error(`请选择有效的${field.label}`);
    }
    result[field.id] = value;
  }
  return result;
}

export function formValuesSummary(draft: TemplateDraft, values: Record<string, string>) {
  return draft.fields.filter(field => field.type !== "images").map(field => `${field.label}：${values[field.id] || "—"}`).join("\n");
}
