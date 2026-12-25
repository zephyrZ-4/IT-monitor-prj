export const TICKET_SUBMIT_TIMEOUT_MS = 30000;
export const TICKET_RESULT_UNKNOWN = "未收到提交结果，请先到工单查询确认是否已入库";
export const TICKET_SUBMIT_FAILED = "提交失败，请稍后重试";

const INTERNAL_ERROR = /relation |column |syntax error|ECONNREF|ENOTFOUND|password authentication|duplicate key|violates |timeout expired|Connection terminated|database|postgres|EPIPE|fetch failed/i;

export function trackingCodeFrom(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const value = (body as { trackingCode?: unknown }).trackingCode;
  return typeof value === "string" ? value.trim() : "";
}

export function publicTicketSubmitError(error: unknown): string {
  if (error instanceof SyntaxError) return "工单内容无效";
  if (!(error instanceof Error) || !error.message.trim()) return TICKET_SUBMIT_FAILED;
  if (INTERNAL_ERROR.test(error.message) || error.message.length > 180) return TICKET_SUBMIT_FAILED;
  return error.message;
}

export function ticketErrorFromBody(body: unknown): string {
  if (!body || typeof body !== "object") return "提交失败";
  const value = (body as { error?: unknown }).error;
  return typeof value === "string" && value.trim() ? value.trim() : "提交失败";
}

export async function readTicketSubmitResponse(response: Response): Promise<string> {
  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try { body = JSON.parse(text); }
    catch {
      if (!response.ok) throw new Error("提交失败，服务器返回了无法识别的内容");
      throw new Error(TICKET_RESULT_UNKNOWN);
    }
  }
  if (!response.ok) throw new Error(ticketErrorFromBody(body));
  const trackingCode = trackingCodeFrom(body);
  if (!trackingCode) throw new Error(TICKET_RESULT_UNKNOWN);
  return trackingCode;
}

export async function postTicket(init: RequestInit): Promise<string> {
  let response: Response;
  try {
    response = await fetch("/api/tickets", { ...init, method: "POST", signal: AbortSignal.timeout(TICKET_SUBMIT_TIMEOUT_MS) });
  } catch {
    throw new Error(TICKET_RESULT_UNKNOWN);
  }
  return readTicketSubmitResponse(response);
}

export function ticketFieldLabel(field: Element): string {
  const wrap = field.closest(".field");
  const text = wrap?.querySelector("span,label")?.textContent || field.getAttribute("aria-label") || "";
  return text.replace(/\*/g, "").trim() || "必填项";
}

export function ticketFormIssue(form: HTMLFormElement): { message: string; field: HTMLElement } | null {
  const fields = Array.from(form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input,select,textarea"));
  for (const field of fields) {
    if (field.disabled || field.type === "hidden" || field.getAttribute("aria-hidden") === "true" || field.tabIndex < 0) continue;
    if (field.checkValidity()) continue;
    const label = ticketFieldLabel(field);
    const message = field.validity.valueMissing || field.validity.badInput
      ? (field instanceof HTMLSelectElement || field.getAttribute("role") === "combobox" ? `请选择${label}` : `请填写${label}`)
      : (field.validationMessage || `请检查${label}`);
    return { message, field };
  }
  return null;
}
