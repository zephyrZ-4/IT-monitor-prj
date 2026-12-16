import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { constants, generateKeyPairSync, privateDecrypt, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { approverAccounts, saveApprovalPolicy, saveApprover } from "../lib/approval-settings";
import { signInApprover } from "../lib/approver-auth";
import { ensureSchema, pool } from "../lib/db";
import { mailRecords, processOneMail, retryMail } from "../lib/mail-queue";
import { mailConfiguration, saveMailBinding, saveMailRecipient, saveMailRule, saveMailSender, saveMailTemplate } from "../lib/mail-settings";
import { mailSender } from "../lib/mail-sender";
import { OaMailClient } from "../lib/oa-mail";
import { saveSubmitterRule } from "../lib/submitter-rules";
import { decideApproval, reassignApproval } from "../lib/ticket-approvals";
import { createTicket, validateTicket } from "../lib/tickets";

async function form(request: IncomingMessage) {
  const parts = [];
  for await (const part of request) parts.push(part);
  return new URLSearchParams(Buffer.concat(parts).toString());
}

async function mockOa(password: string) {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const deliveries: Array<{ recipient: string | null; subject: string | null; html: string | null }> = [];
  let logins = 0, forceReauth = false, unknown = false, networkBeforeSend = false;

  const reply = (response: ServerResponse, body: object, status = 200) => {
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(body));
  };
  const decrypt = (value: string | null) => {
    assert.ok(value?.endsWith("--separator--"));
    const block = privateDecrypt({ key: privateKey, padding: constants.RSA_NO_PADDING }, Buffer.from(value!.split("--separator--")[0], "base64"));
    assert.deepEqual([...block.subarray(0, 2)], [0, 2]);
    return block.subarray(block.indexOf(0, 2) + 1).toString("utf8");
  };
  const server = createServer(async (req, response) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (url.pathname === "/rsa/weaver.rsa.GetRsaInfo") {
        assert.ok(url.searchParams.get("ts"));
        return reply(response, { rsa_pub: publicKey.export({ type: "spki", format: "der" }).toString("base64"), rsa_code: "iv-seed", rsa_flag: "--separator--" });
      }
      if (url.pathname === "/api/hrm/login/checkLogin") {
        const data = await form(req);
        assert.equal(decrypt(data.get("loginid")), "mock-senderiv-seed");
        assert.equal(decrypt(data.get("userpassword")), password + "iv-seed");
        assert.equal(data.get("logintype"), "1");
        response.setHeader("Set-Cookie", ["JSESSIONID=local-only; Path=/; HttpOnly", "mockTenant=fixture; Path=/"]);
        logins++;
        return reply(response, { msgcode: "0", loginstatus: "true" });
      }
      assert.match(req.headers.cookie ?? "", /JSESSIONID=local-only/);
      assert.match(req.headers.cookie ?? "", /mockTenant=fixture/);
      if (url.pathname === "/api/public/browser/complete/1") {
        assert.equal(url.searchParams.get("q"), "同名");
        return reply(response, { datas: [{ id: 100, name: "同名", departmentname: "甲部门" }, { id: 200, name: "同名", departmentname: "乙部门" }] });
      }
      if (url.pathname === "/api/email/add/emailAdd") {
        if (networkBeforeSend) { networkBeforeSend = false; return reply(response, {}, 503); }
        if (forceReauth) { forceReauth = false; response.writeHead(302, { Location: "/should-not-follow" }); response.end(); return; }
        return reply(response, { status: "1", email_sendsessionUUid: "fixture-session", emailAddBean: { sendFrom_internal: [{ key: "900", selected: true }] } });
      }
      if (url.pathname === "/api/email/base/send") {
        const data = await form(req);
        const recipient = data.get("internaltonewIds");
        assert.deepEqual(JSON.parse(data.get("internaltonew") ?? "[]"), [{ id: recipient, type: "resource", userids: recipient }]);
        assert.match(req.headers["content-type"] ?? "", /^application\/x-www-form-urlencoded/);
        assert.equal(data.get("isInternal"), "1");
        assert.equal(data.get("sessionUUid"), "fixture-session");
        assert.equal(data.get("hrmAccountid"), "900");
        assert.equal(data.has("savedraft"), false);
        deliveries.push({ recipient, subject: data.get("subject"), html: data.get("mouldtext") });
        if (unknown) { unknown = false; req.socket.destroy(); return; }
        return reply(response, { status: "1", isSend: "true", mailId: String(deliveries.length) });
      }
      throw new Error("Unexpected request to mock OA");
    } catch (error) {
      console.error(error);
      reply(response, { error: "Mock OA assertion failed" }, 500);
    }
  });
  await new Promise<void>((resolve, reject) => server.listen(0, "127.0.0.1", resolve).once("error", reject));
  return {
    server, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, deliveries, logins: () => logins,
    expire: () => { forceReauth = true; }, loseReceipt: () => { unknown = true; }, failBeforeSend: () => { networkBeforeSend = true; },
  };
}

async function main() {
  assert.match(process.env.DB_NAME ?? "", /^cluster_monitor_test_/);
  assert.equal(process.env.DATABASE_URL, undefined);
  process.env.POLARION_SETTINGS_KEY ||= "a".repeat(64);
  const secret = randomUUID();
  const mock = await mockOa(secret);
  let web: ChildProcess | undefined;
  try {
    await ensureSchema();
    const db = pool(), type = "opinion-access";
    const submit = (body = {}) => createTicket(validateTicket({ type, applicantName: "试验人员", employeeId: "0007", ...body }), "unknown");
    const recordFor = async (id: string) => (await mailRecords(1)).rows.filter(record => record.ticket_id === id);
    const checkPending = async (id: string, states: string[]) => assert.deepEqual((await recordFor(id)).map(row => row.state).sort(), states.sort());
    const beforeEnabled = await submit();
    assert.equal((await recordFor(beforeEnabled.id)).length, 0);
    const first = await mailConfiguration();
    assert.ok(!first.sender.hasPassword);
    const settings = { oaUrl: mock.base, platformUrl: "http://platform.local", username: "mock-sender", defaultRecipients: [] as string[] };
    await saveMailSender({ ...settings, password: secret });
    assert.ok(!(await db.query("SELECT password_encrypted FROM oa_mail_settings WHERE id=1")).rows[0].password_encrypted.includes(secret));
    assert.ok(!JSON.stringify(await mailConfiguration()).includes(secret));
    await assert.rejects(saveMailSender({ ...settings, oaUrl: "http://another-oa.local", password: "" }), /重新填写密码/);
    const client = new OaMailClient(await mailSender());
    const contacts = await client.findPeople("同名");
    assert.deepEqual(contacts.map(person => person.id), ["100", "200"]);
    for (const person of contacts) await saveMailRecipient(person);
    mock.expire();
    assert.equal((await client.prepare()).sessionId, "fixture-session");
    assert.equal(mock.logins(), 2);
    await saveMailSender({ ...settings, defaultRecipients: ["100"] });
    await saveMailRule(type, { enabled: true, recipients: [] });
    await saveMailTemplate("processing", { subject: "通知 {{状态}}", body: "<img onerror=oops>\n{{处理链接}}" });

    await saveSubmitterRule(type, { restricted: true, people: [{ name: "试验人员", employeeId: "0007" }, { name: "另一人", employeeId: "0008" }] });
    await assert.rejects(submit({ employeeId: "7" }), /仅限指定人员/);
    await assert.rejects(submit({ applicantName: "另一人" }), /仅限指定人员/);
    assert.equal(await processOneMail(), false);
    const unrestricted = await submit({ type: "polarion-user", applicantName: "任何人", employeeId: "900" });
    assert.ok(unrestricted.id);
    await saveSubmitterRule("polarion-user", { restricted: true, people: [{ name: "试验人员", employeeId: "0007" }] });
    const additionalApplicants = [{ applicantName: "追加申请人", employeeId: "987" }];
    assert.ok((await submit({ type: "polarion-user", additionalApplicants })).id);
    await assert.rejects(submit({ type: "polarion-user", applicantName: "其他人", employeeId: "111",
      additionalApplicants: [{ applicantName: "试验人员", employeeId: "0007" }] }), /仅限指定人员/);
    const direct = await submit();
    assert.ok(await processOneMail());
    await checkPending(direct.id, ["sent"]);
    assert.equal(mock.deliveries[0].recipient, "100");
    assert.equal(mock.deliveries[0].subject, "通知 待处理");
    assert.match(mock.deliveries[0].html ?? "", /&lt;img/);
    assert.ok(mock.deliveries[0].html?.includes(`href="http://platform.local/admin/tickets/${direct.id}"`));

    const password = randomUUID();
    await saveApprover({ username: "mail-approver", name: "测试审批人", password, enabled: true });
    await saveApprover({ username: "mail-unbound", name: "待绑定审批人", password, enabled: true });
    const accounts = await approverAccounts();
    const approver = accounts.find(account => account.username === "mail-approver")!;
    const unbound = accounts.find(account => account.username === "mail-unbound")!;
    await saveMailBinding(approver.id, "200");
    await saveApprovalPolicy(type, { mode: "online", approverIds: [approver.id, unbound.id] });
    const auth = await signInApprover({ username: "mail-approver", password }, "test-ip");
    assert.equal(auth.status, 200);
    if (auth.status !== 200) throw new Error("Fixture login failed");
    const pending = await submit({ approval: { mode: "online", value: unbound.id } });
    assert.ok(await processOneMail());
    await checkPending(pending.id, ["failed"]);
    const admin = (await db.query<{ id: string; username: string }>("SELECT id::text,username FROM admins LIMIT 1")).rows[0];
    await reassignApproval(pending.id, approver.id, admin);
    assert.ok(await processOneMail());
    assert.equal(mock.deliveries[1].recipient, "200");
    assert.ok(mock.deliveries[1].html?.includes(`/approvals/${pending.id}`));
    assert.equal(await decideApproval(pending.id, auth.token, { action: "approved", note: "同意" }), "ok");
    assert.ok(await processOneMail());
    assert.equal(mock.deliveries[2].recipient, "100");
    await checkPending(pending.id, ["skipped", "sent", "sent"]);

    const rejected = await submit({ approval: { mode: "online", value: approver.id } });
    assert.equal(await decideApproval(rejected.id, auth.token, { action: "rejected", note: "需要说明" }), "ok");
    assert.equal(await processOneMail(), false);
    await checkPending(rejected.id, ["skipped"]);
    await saveApprovalPolicy(type, { mode: "offline", offlineNames: ["线下负责人"] });
    const offline = await submit({ approval: { mode: "offline", value: "线下负责人" } });
    mock.failBeforeSend();
    assert.ok(await processOneMail());
    await checkPending(offline.id, ["queued"]);
    await db.query("UPDATE oa_mail_queue SET next_attempt_at=now() WHERE ticket_id=$1", [offline.id]);
    mock.loseReceipt();
    assert.ok(await processOneMail());
    await checkPending(offline.id, ["uncertain"]);
    assert.equal(await processOneMail(), false);
    const [uncertain] = await recordFor(offline.id);
    await assert.rejects(retryMail(uncertain.id, false), /先检查/);
    await retryMail(uncertain.id, true);
    assert.ok(await processOneMail());
    await checkPending(offline.id, ["sent"]);

    await saveSubmitterRule(type, { restricted: false, people: [] });
    const queued = await submit({ applicantName: "重新开放", approval: { mode: "offline", value: "线下负责人" } });
    if (process.env.TEST_MAIL_STANDALONE === "1") {
      const portProbe = createServer();
      await new Promise<void>(resolve => portProbe.listen(0, "127.0.0.1", resolve));
      const port = String((portProbe.address() as AddressInfo).port);
      await new Promise<void>(resolve => portProbe.close(() => resolve()));
      web = spawn(process.execPath, [".next/standalone/start-web.cjs"], { env: { ...process.env, HOSTNAME: "127.0.0.1", PORT: port }, stdio: "inherit" });
      const base = `http://127.0.0.1:${port}`;
      for (let i = 0; i < 40; i++) {
        if ((await recordFor(queued.id))[0].state === "sent") break;
        assert.equal(web.exitCode, null);
        await delay(250);
      }
      assert.equal((await recordFor(queued.id))[0].state, "sent", JSON.stringify(await recordFor(queued.id)));
      const authResponse = await fetch(base + "/api/admin/login", { method: "POST", headers: { Origin: base, "Content-Type": "application/json" }, body: JSON.stringify({ username: admin.username, password: process.env.ADMIN_PASSWORD }) });
      assert.equal(authResponse.status, 200);
      const cookie = authResponse.headers.getSetCookie()[0].split(";", 1)[0];
      for (const [path, heading] of [["/admin/mail", "邮件通知"], ["/admin/mail?section=history", "发送记录"], ["/admin/submitter-rules", "提单人限制"]]) {
        const page = await fetch(base + path, { headers: { Cookie: cookie } });
        assert.equal(page.status, 200);
        assert.ok((await page.text()).includes(heading));
      }
      const forbidden = await fetch(base + "/api/admin/mail", { method: "POST", headers: { Origin: base, "Content-Type": "application/json" }, body: JSON.stringify({ action: "testLogin" }) });
      assert.equal(forbidden.status, 401);
    }
    console.log("邮件与提单限制测试通过：姓名/工号、OA 会话与回执、在线审批/驳回/改派、超时补发及后台队列。");
  } finally {
    if (web && web.exitCode === null) { web.kill(); await new Promise<void>(resolve => web?.once("exit", () => resolve())); }
    mock.server.closeAllConnections();
    await new Promise<void>(resolve => mock.server.close(() => resolve()));
    await pool().end();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
