import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { approvalPolicy, approverAccounts, publicApproval, saveApprovalPolicy, saveApprover } from "../lib/approval-settings";
import { approverSession, signInApprover } from "../lib/approver-auth";
import { ticketDetail, tickets } from "../lib/data";
import { ensureSchema, pool } from "../lib/db";
import { decideTicket } from "../lib/opinion-keys";
import { approvalHistory, assignedApprovals, decideApproval, parseApprovalDecision, reassignApproval } from "../lib/ticket-approvals";
import { createTicket, listTicketSummaries, lookupTicket, validateTicket } from "../lib/tickets";

async function main() {
  assert.match(process.env.DB_NAME ?? "", /^cluster_monitor_test_/, "必须使用独立测试数据库");
  assert.equal(process.env.DATABASE_URL, undefined, "使用 DB_NAME 等变量连接隔离测试库");
  await ensureSchema();
  const db = pool();
  const suffix = randomUUID().slice(0, 8);
  const employeeId = `000${suffix}`;
  const type = "opinion-access";
  const applicant = { employeeId, type, applicantName: "集成测试" };
  const admin = (await db.query<{ id: string; username: string }>("SELECT id::text,username FROM admins LIMIT 1")).rows[0];
  const first = `first-${suffix}`, second = `second-${suffix}`;
  const password = "123456", reset = "654321";
  const ids: string[] = [];
  const originalPolicy = (await db.query("SELECT * FROM ticket_approval_policies WHERE ticket_type=$1", [type])).rows[0];
  async function create(body: unknown) {
    const ticket = await createTicket(validateTicket(body), "unknown");
    ids.push(ticket.id);
    return ticket;
  }
  async function login(username: string, secret: string) {
    const result = await signInApprover({ username, password: secret }, suffix);
    assert.equal(result.status, 200);
    if (result.status !== 200) throw new Error("登录失败");
    return result.token;
  }
  try {
    const resource = await approvalPolicy(db, "cluster-adjustment");
    assert.equal(resource.mode, "offline");
    assert.ok(resource.offlineNames.length > 0);
    const legacy = await db.query<{ id: string }>(`INSERT INTO tickets(id,tracking_code,applicant_name,employee_id,ticket_type,details)
      VALUES($1,$2,'历史工单',$3,'cluster-adjustment','{"approver":"原审批人"}') RETURNING id`, [randomUUID(), `legacy-${suffix}`, employeeId]);
    ids.push(legacy.rows[0].id);
    assert.equal((await lookupTicket(`legacy-${suffix}`, employeeId, "cluster-adjustment")).approval_state, "offline");

    await saveApprovalPolicy(type, { mode: "none" });
    const direct = await create(applicant);
    assert.equal((await ticketDetail(direct.id))?.ticket.approval_state, "none");
    await decideTicket(direct.id, "已处理", "直接处理", admin.id, 2);
    assert.ok((await lookupTicket(direct.trackingCode, employeeId, type)).access_key);

    await saveApprovalPolicy(type, { mode: "offline", offlineNames: ["线下甲", "线下乙"] });
    await assert.rejects(create(applicant), /请选择一位审批人/);
    const offline = await create({ ...applicant, approval: { mode: "offline", value: "线下乙" } });
    assert.equal((await ticketDetail(offline.id))?.ticket.details.approver, "线下乙");
    await decideTicket(offline.id, "处理中", "线下确认后处理", admin.id, undefined);

    await assert.rejects(saveApprover({ username: first, name: "审批甲", password: "12345", enabled: true }), /密码须为 6–128/);
    await saveApprover({ username: first, name: "审批甲", password, enabled: true });
    await saveApprover({ username: second, name: "审批乙", password, enabled: true });
    const accounts = await approverAccounts();
    const a = accounts.find(account => account.username === first)!;
    const b = accounts.find(account => account.username === second)!;
    const tokenA = await login(first, password), tokenB = await login(second, password);
    await saveApprovalPolicy(type, { mode: "online", approverIds: [a.id] });
    const policy = await publicApproval(type);
    assert.deepEqual(policy, { mode: "online", options: [{ value: a.id, name: a.name }] });
    await assert.rejects(create({ ...applicant, approval: { mode: "online", value: "" } }), /请选择一位审批人/);
    await assert.rejects(create({ ...applicant, approval: { mode: "offline", value: "线下乙" } }), /审批设置已变更/);
    await assert.rejects(create({ ...applicant, approval: { mode: "online", value: b.id } }), /请选择有效的审批人/);
    const pending = await create({ ...applicant, approval: { mode: "online", value: a.id } });
    assert.equal((await ticketDetail(pending.id, a.id))?.ticket.approval_state, "pending");
    assert.equal(await ticketDetail(pending.id, b.id), null);
    assert.ok((await assignedApprovals(a.id, true, 1)).rows.some(row => row.id === pending.id));
    assert.ok(!(await tickets({ category: "", type, status: "待处理" })).rows.some(row => row.id === pending.id));
    assert.equal((await lookupTicket(pending.trackingCode, employeeId, type)).status, "待审批");
    await assert.rejects(decideTicket(pending.id, "已处理", "越过审批", admin.id, 3), /尚未通过在线审批/);
    assert.equal((await lookupTicket(pending.trackingCode, employeeId, type)).access_key, null);
    const approve = parseApprovalDecision({ action: "approved", note: "同意" });
    assert.equal(await decideApproval(pending.id, tokenB, approve), "not-found");
    await saveApprovalPolicy(type, { mode: "online", approverIds: [a.id, b.id] });
    const selected = await create({ ...applicant, approval: { mode: "online", value: b.id } });
    assert.equal(await ticketDetail(selected.id, a.id), null);
    assert.equal((await ticketDetail(selected.id, b.id))?.ticket.approval_state, "pending");
    assert.equal((await ticketDetail(selected.id))?.ticket.approval_approver_id, b.id);

    await saveApprovalPolicy(type, { mode: "none" });
    assert.equal((await ticketDetail(pending.id))?.ticket.approval_state, "pending");
    await saveApprover({ id: a.id, name: a.name, enabled: false });
    assert.equal(await approverSession(tokenA), null);
    assert.equal((await signInApprover({ username: first, password }, suffix)).status, 401);
    await reassignApproval(pending.id, b.id, admin);
    assert.equal(await ticketDetail(pending.id, a.id), null);
    assert.equal(await decideApproval(pending.id, tokenA, approve), "unauthorized");

    await saveApprover({ id: b.id, name: b.name, enabled: true, password: reset });
    assert.equal(await approverSession(tokenB), null);
    assert.equal((await signInApprover({ username: second, password }, suffix)).status, 401);
    const newToken = await login(second, reset);
    assert.deepEqual((await Promise.all([decideApproval(pending.id, newToken, approve), decideApproval(pending.id, newToken, approve)])).sort(), ["conflict", "ok"]);
    assert.deepEqual((await approvalHistory(pending.id)).map(event => event.action), ["assigned", "reassigned", "approved"]);
    assert.ok((await tickets({ category: "", type, status: "待处理" })).rows.some(row => row.id === pending.id));
    await decideTicket(pending.id, "已处理", "完成", admin.id, 4);
    assert.ok((await lookupTicket(pending.trackingCode, employeeId, type)).access_key);

    await saveApprovalPolicy(type, { mode: "online", approverIds: [b.id] });
    const rejected = await create({ ...applicant, approval: { mode: "online", value: b.id } });
    assert.throws(() => parseApprovalDecision({ action: "rejected", note: " " }), /驳回原因/);
    assert.equal(await decideApproval(rejected.id, newToken, parseApprovalDecision({ action: "rejected", note: "信息不完整" })), "ok");
    await assert.rejects(decideTicket(rejected.id, "已处理", "绕过驳回", admin.id, 4), /尚未通过在线审批/);
    const result = await lookupTicket(rejected.trackingCode, employeeId, type);
    assert.equal(result.status, "审批驳回");
    assert.equal(result.approval_note, "信息不完整");
    const summary = (await listTicketSummaries(employeeId, type, 1)).rows.find(row => row.status === "审批驳回");
    assert.deepEqual(Object.keys(summary ?? {}).sort(), ["created_at", "status", "ticket_type"]);
    console.log("审批集成测试通过：三种模式、旧工单、跨账号限制、改派、并发审批和密码重置");
  } finally {
    await db.query("DELETE FROM ticket_processing_history WHERE ticket_id=ANY($1::uuid[])", [ids]);
    await db.query("DELETE FROM opinion_keys WHERE ticket_id=ANY($1::uuid[])", [ids]);
    await db.query("DELETE FROM tickets WHERE id=ANY($1::uuid[])", [ids]);
    if (originalPolicy) {
      await db.query("UPDATE ticket_approval_policies SET mode=$2,offline_names=$3,approver_ids=$4 WHERE ticket_type=$1", [type, originalPolicy.mode, originalPolicy.offline_names, originalPolicy.approver_ids]);
    } else await db.query("DELETE FROM ticket_approval_policies WHERE ticket_type=$1", [type]);
    await db.query("DELETE FROM ticket_approver_login_attempts WHERE username=ANY($1::text[])", [[first, second]]);
    await db.query("DELETE FROM ticket_approvers WHERE username=ANY($1::text[])", [[first, second]]);
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => pool().end());
