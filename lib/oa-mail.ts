import { constants, createPublicKey, publicEncrypt } from "node:crypto";
import { execFile } from "node:child_process";
import { resolve } from "node:path";

export type OaRecipient = { id: string; name: string; department: string };
export type OaSender = { oaUrl: string; username: string; password: string; version: number };

export class OaMailError extends Error {
  constructor(message: string, readonly outcome: "retry" | "failed" | "uncertain" = "failed") { super(message); }
}

class OaLoginRequired extends OaMailError {}

export function mailBaseUrl(raw: unknown, label: string): string {
  if (typeof raw !== "string" || raw.length > 500) throw new Error(`${label}无效`);
  const value = raw.trim();
  if (!value) return "";
  let url: URL;
  try { url = new URL(value); } catch { throw new Error(`${label}须为完整的 HTTP 或 HTTPS 地址`); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error(`${label}须为不含账号、查询参数和片段的 HTTP 或 HTTPS 地址`);
  }
  return url.href.replace(/\/+$/, "");
}

export function isOaId(value: unknown): value is string {
  return typeof value === "string" && /^[1-9][0-9]{0,17}$/.test(value);
}

type OaData = Record<string, unknown>;
const record = (input: unknown): OaData => input && typeof input === "object" && !Array.isArray(input) ? input as OaData : {};

type OaCookie = { name: string; value: string; domain: string; path: string; secure: boolean; expires: number | null };
type TransportResponse = { status: number; payload: unknown; cookies: OaCookie[] } | { connectionError: true };

function oaRequest(input: { url: string; method: "GET" | "POST"; query: Record<string, string>; form?: Record<string, string>; cookies: OaCookie[]; timeout: number }) {
  return new Promise<TransportResponse>((fulfilled, rejected) => {
    const python = process.platform === "win32" ? "python" : "python3";
    const child = execFile(python, [resolve("scripts/oa-request.py")], { timeout: (input.timeout + 5) * 1000, maxBuffer: 2 * 1024 * 1024, windowsHide: true }, (error, output) => {
      if (error) { rejected(error); return; }
      try { fulfilled(JSON.parse(output) as TransportResponse); }
      catch (cause) { rejected(cause); }
    });
    child.stdin?.on("error", () => {});
    child.stdin?.end(JSON.stringify(input), "utf8");
  });
}

export class OaMailClient {
  private cookies: OaCookie[] = [];
  private signedIn = false;

  constructor(private readonly sender: OaSender) {}

  private async request(operation: string, path: string, query: Record<string, string>, form?: Record<string, string>) {
    let response: TransportResponse;
    try {
      response = await oaRequest({ url: this.sender.oaUrl + path, method: form ? "POST" : "GET", query, form,
        cookies: this.cookies, timeout: path === "/api/email/base/send" ? 30 : 15 });
    } catch { throw new OaMailError(`${operation}时 OA 请求进程失败或超时`, "retry"); }
    if ("connectionError" in response) throw new OaMailError(`${operation}时无法连接 OA 或请求超时`, "retry");
    const { status, payload, cookies } = response;
    this.cookies = cookies;
    if (status === 401 || status === 403 || (status >= 300 && status < 400)) {
      throw new OaLoginRequired(`${operation}时 OA 会话无效或没有权限`);
    }
    if (status < 200 || status >= 300) {
      throw new OaMailError(`${operation}时 OA 返回 HTTP ${status}`, status >= 500 || status === 429 ? "retry" : "failed");
    }
    if (payload === null) throw new OaLoginRequired(`${operation}时 OA 没有返回有效的接口数据`);
    return record(payload);
  }

  async login() {
    this.cookies = [];
    this.signedIn = false;
    const { rsa_pub, rsa_code, rsa_flag } = await this.request("获取登录公钥", "/rsa/weaver.rsa.GetRsaInfo", { ts: String(Date.now()) });
    if (typeof rsa_pub !== "string" || typeof rsa_code !== "string" || typeof rsa_flag !== "string") {
      throw new OaMailError("OA 没有返回登录加密参数");
    }
    const encrypted = (value: string) => {
      try {
        const key = createPublicKey({ key: Buffer.from(rsa_pub, "base64"), format: "der", type: "spki" });
        const chunks: string[] = [];
        const max = Math.floor((key.asymmetricKeyDetails?.modulusLength ?? 0) / 8) - 11;
        let text = "";
        for (const point of value) {
          if (Buffer.byteLength(point + rsa_code) > max) throw new Error("RSA 参数无效");
          if (text.length >= 240 || Buffer.byteLength(text + point + rsa_code) > max) {
            chunks.push(text);
            text = "";
          }
          text += point;
        }
        chunks.push(text);
        return chunks.map(chunk => publicEncrypt({ key, padding: constants.RSA_PKCS1_PADDING }, Buffer.from(chunk + rsa_code)).toString("base64") + rsa_flag).join("");
      } catch { throw new OaMailError("无法使用 OA 返回的公钥加密登录信息"); }
    };
    const result = await this.request("提交登录请求", "/api/hrm/login/checkLogin", {}, {
      islanguid: "7", loginid: encrypted(this.sender.username), userpassword: encrypted(this.sender.password),
      dynamicPassword: "", tokenAuthKey: "", validatecode: "", validateCodeKey: "", logintype: "1", messages: "", isie: "false", appid: "", service: "", isRememberPassword: "false",
    });
    if (String(result.msgcode) !== "0" || String(result.loginstatus) !== "true" || !this.cookies.length) {
      throw new OaMailError("OA 登录失败，请检查账号、密码及登录要求");
    }
    this.signedIn = true;
  }

  private async withSession<T>(work: () => Promise<T>) {
    if (!this.signedIn) await this.login();
    try { return await work(); }
    catch (error) {
      if (!(error instanceof OaLoginRequired)) throw error;
      await this.login();
      return work();
    }
  }

  async findPeople(query: string): Promise<OaRecipient[]> {
    const result = await this.withSession(() => this.request("搜索收件人", "/api/public/browser/complete/1", { q: query, __random__: String(Date.now()) }));
    if (!Array.isArray(result.datas)) throw new OaMailError("OA 没有返回收件人列表");
    return result.datas.map(entry => {
      const value = record(entry);
      return { id: String(value.id ?? ""), name: String(value.name ?? "").trim(), department: String(value.departmentname ?? "").trim() };
    }).filter(person => isOaId(person.id) && person.name).slice(0, 30);
  }

  async prepare() {
    const result = await this.withSession(async () => {
      const value = await this.request("初始化发信", "/api/email/add/emailAdd", { __random__: String(Date.now()) });
      if (String(value.status) !== "1" || typeof value.email_sendsessionUUid !== "string" || !value.email_sendsessionUUid) {
        throw new OaLoginRequired("OA 未能初始化发信会话");
      }
      return value;
    });
    const accounts = record(result.emailAddBean).sendFrom_internal;
    const candidates = Array.isArray(accounts) ? accounts.map(record) : [];
    const from = candidates.find(account => String(account.selected) === "true" || String(account.selected) === "1") ?? candidates[0];
    const senderId = String(from?.key ?? "");
    if (!isOaId(senderId)) throw new OaMailError("OA 未返回可用的内部邮件发件人");
    return { sessionId: String(result.email_sendsessionUUid), senderId };
  }

  async send(prepared: { sessionId: string; senderId: string }, recipientId: string, subject: string, html: string) {
    if (!isOaId(recipientId)) throw new OaMailError("内部收件人无效");
    let result: OaData;
    try {
      result = await this.request("发送邮件", "/api/email/base/send", {}, {
        mailid: "-1", mailAccountId: "", hrmAccountid: prepared.senderId, isInternal: "1", isSendApart: "0", flag: "-1",
        internaltonew: JSON.stringify([{ id: recipientId, type: "resource", userids: recipientId }]), internaltonewIds: recipientId,
        internalccnew: "[]", internalbccnew: "[]", internalccnewIds: "", internalbccnewIds: "", to: "", cc: "", bcc: "",
        usernameTo: "[]", usernameCc: "[]", usernameBcc: "[]", subject, mouldtext: html, hasfile: "0", oldmailid: "-1",
        accids: "", delaccids: "", priority: "0", savesend: "1", texttype: "0", needReceipt: "0", op_isTimingSend: "0",
        timingdate: "", sessionUUid: prepared.sessionId, classification: "", secretDeadline: "",
      });
    } catch { throw new OaMailError("发信后未拿到明确回执，请核对 OA 已发送记录", "uncertain"); }
    if (String(result.status) === "1" && String(result.isSend) === "true") return String(result.mailId ?? "").slice(0, 80);
    if (String(result.isSend) === "false") throw new OaMailError("OA 明确返回未发送，请检查发件权限和收件人");
    throw new OaMailError("OA 发信回执不明确，请核对 OA 已发送记录", "uncertain");
  }
}
