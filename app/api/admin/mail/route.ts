import { NextRequest, NextResponse } from "next/server";
import { isApproverId } from "@/lib/approval-types";
import { getAdmin, sameOrigin } from "@/lib/auth";
import { pool } from "@/lib/db";
import { retryMail } from "@/lib/mail-queue";
import { removeMailRecipient, saveMailBinding, saveMailRecipient, saveMailRule, saveMailSender, saveMailTemplate } from "@/lib/mail-settings";
import { mailSender } from "@/lib/mail-sender";
import { mailHtml } from "@/lib/mail-types";
import { isOaId, OaMailClient } from "@/lib/oa-mail";
import { isTicketType, ticketTypes } from "@/lib/ticket-types";

export async function POST(request: NextRequest) {
  const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (!(await sameOrigin())) return json({ error: "请求来源无效" }, 403);
  if (!(await getAdmin())) return json({ error: "请先登录管理员账号" }, 401);
  try {
    const { action, ...body } = await request.json();
    switch (action) {
      case "sender": await saveMailSender(body.settings); break;
      case "recipient": await saveMailRecipient(body.person); break;
      case "removeRecipient": await removeMailRecipient(body.id); break;
      case "binding": await saveMailBinding(body.approverId, body.oaId); break;
      case "rule": {
        const type: unknown = body.type;
        if (!isTicketType(type) || ticketTypes[type].legacy) throw new Error("请选择有效的工单类型");
        await saveMailRule(type, body.rule);
        break;
      }
      case "template": {
        if (body.event !== "approval" && body.event !== "processing") throw new Error("请选择有效的通知类型");
        await saveMailTemplate(body.event, body.template);
        break;
      }
      case "testLogin": {
        const client = new OaMailClient(await mailSender());
        await client.login();
        break;
      }
      case "search": {
        const query = typeof body.query === "string" ? body.query.trim() : "";
        if (!query || query.length > 100) throw new Error("请输入要查找的 OA 姓名");
        const client = new OaMailClient(await mailSender());
        return json({ people: await client.findPeople(query) });
      }
      case "testSend": {
        if (!isOaId(body.id)) throw new Error("请选择已确认的测试收件人");
        const client = new OaMailClient(await mailSender());
        if (!(await pool().query("SELECT 1 FROM oa_mail_recipients WHERE oa_id=$1", [body.id])).rowCount) throw new Error("请先将测试收件人保存到收件人目录");
        const mailId = await client.send(await client.prepare(), body.id, "【IT 工作平台】邮件通知测试", mailHtml("这是一封邮件通知测试，请在 OA 的内部邮件收件箱核对。"));
        return json({ ok: true, mailId });
      }
      case "retry": {
        if (!isApproverId(body.id)) throw new Error("发送记录无效");
        await retryMail(body.id, body.confirmed === true);
        break;
      }
      default: return json({ error: "操作无效" }, 400);
    }
    return json({ ok: true });
  } catch (cause) {
    return json({ error: cause instanceof Error && !("code" in cause) ? cause.message : "邮件操作失败，请稍后重试" }, 400);
  }
}
