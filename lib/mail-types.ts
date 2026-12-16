export const mailEvents = { approval: "待审批", processing: "待处理" } as const;
export type MailEvent = keyof typeof mailEvents;
export const mailStates = {
  queued: "待发送", preparing: "正在连接", sending: "发送中", sent: "已发送", failed: "发送失败", uncertain: "待核实", skipped: "已跳过",
} as const;
export type MailState = keyof typeof mailStates;
export type MailTemplate = { subject: string; body: string };
export const defaultMailTemplates: Record<MailEvent, MailTemplate> = {
  approval: { subject: "【待审批】{{工单类型}}", body: "有一张{{工单类型}}工单等待您审批。\n提交时间：{{提交时间}}\n请登录平台查看：{{处理链接}}" },
  processing: { subject: "【待处理】{{工单类型}}", body: "有一张{{工单类型}}工单等待处理。\n提交时间：{{提交时间}}\n请登录平台查看：{{处理链接}}" },
};

export const templateFields = ["工单类型", "状态", "提交时间", "处理链接"] as const;
type Fields = Record<typeof templateFields[number], string>;
const placeholder = /\{\{([^{}]+)\}\}/g;

export function renderMailTemplate(template: MailTemplate, fields: Fields): MailTemplate {
  const fill = (text: string) => text.replaceAll(placeholder, (match, key: keyof Fields) => Object.hasOwn(fields, key) ? fields[key] : match);
  return { subject: fill(template.subject), body: fill(template.body) };
}

export function validateMailTemplate(raw: unknown): MailTemplate {
  const value = raw as Partial<MailTemplate> | null;
  const subject = typeof value?.subject === "string" ? value.subject.trim() : "";
  const body = typeof value?.body === "string" ? value.body.trim() : "";
  if (!subject || subject.length > 150 || /[\r\n]/.test(subject) || !body || body.length > 3000) throw new Error("标题须为 1–150 字，正文须为 1–3000 字");
  for (const [, name] of `${subject}\n${body}`.matchAll(placeholder)) {
    if (!templateFields.some(field => field === name)) throw new Error(`模板变量无效：${name}`);
  }
  return { subject, body };
}

export function mailHtml(body: string) {
  const escape = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
  const html = body.split(/(https?:\/\/[^\s<>"']+)/g).map((part, index) => {
    const text = escape(part);
    return index % 2 ? `<a href="${text}">${text}</a>` : text.replace(/\r?\n/g, "<br>");
  }).join("");
  return `<div id="wea_rich_text_default_font" style="font-size:14px;">${html}</div>`;
}
