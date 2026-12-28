import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTicketLookup, validateTicket } from "../lib/tickets";
import { publicTicketSubmitError, readTicketSubmitResponse, TICKET_RESULT_UNKNOWN, trackingCodeFrom } from "../lib/ticket-submit";
import { readTicketImages } from "../lib/ticket-images";
import { validateTicketOptions } from "../lib/ticket-settings";
import { exportDefinition } from "../lib/export-schema";
import { ticketMenuGroups } from "../lib/navigation";
import { isTicketId, ticketTypeLabel, ticketTypesForCategory } from "../lib/ticket-types";
import { ticketDetail } from "../lib/data";

const applicant = { applicantName: "测试提单人", employeeId: "00001" };
const application = { name: "测试姓名", project: "项目A", actualUser: "测试使用人", purpose: "项目开发需要" };
const info = { account: "test", field: "状态", requestedValue: "停用", reason: "项目结束" };

test("工单分组保留意见填写申请，操作入口不混入工单列表，历史工单排在最后", () => {
  const cluster = ["信息变更", "账号申请", "资源调整", "问题处理"];
  const polarion = ["意见填写工单", "用户申请", "密码找回", "工作处理"];
  assert.deepEqual(ticketMenuGroups.find(group => group.id === "cluster")?.links.map(entry => entry.label), cluster);
  assert.deepEqual(ticketMenuGroups.find(group => group.id === "polarion")?.links.map(entry => entry.label), polarion);
  assert.deepEqual(ticketTypesForCategory("cluster").map(([, entry]) => entry.label), [...cluster, "资源工单（历史）"]);
  assert.deepEqual(ticketTypesForCategory("polarion").map(([, entry]) => entry.label), polarion);
  assert.equal(ticketTypesForCategory("cluster")[0][0], "cluster-user-change");
  assert.equal(ticketTypeLabel("cluster-user-change"), "集群 · 信息变更");
});

test("意见填写工单只需提单人信息，不套用其他服务工单必填详情", () => {
  const ticket = validateTicket({ ...applicant, type: "opinion-access" });
  assert.equal(ticket.type, "opinion-access");
  assert.deepEqual(ticket.items, []);
  assert.throws(() => validateTicket({ ...applicant, type: "opinion-access", items: [info] }), /不需要/);
});

test("无效的工单和图片编号返回不存在，避免进入 UUID 数据库查询", async () => {
  assert.equal(isTicketId("11111111-1111-1111-1111-111111111111"), true);
  assert.equal(isTicketId("1".repeat(36)), false);
  assert.equal(isTicketId("not-an-id"), false);
  assert.equal(await ticketDetail("not-an-id"), null);
});

test("Polarion 用户申请保留多人申请和工号去重", () => {
  assert.equal(validateTicket({ ...applicant, type: "polarion-user", additionalApplicants: [{ applicantName: "第二人", employeeId: "00002" }] }).additionalApplicants?.length, 1);
  assert.throws(() => validateTicket({ ...applicant, type: "polarion-user", additionalApplicants: [applicant] }), /重复/);
});

test("集群账号申请接受十项，拒绝十一项及不完整事项", () => {
  const body = { ...applicant, type: "cluster-account", details: { applications: Array.from({ length: 10 }, () => ({ ...application })) } };
  assert.equal(validateTicket(body).details?.applications?.length, 10);
  assert.throws(() => validateTicket({ ...body, details: { applications: [...body.details.applications, application] } }), /1–10/);
  assert.throws(() => validateTicket({ ...body, details: { applications: [{ ...application, project: "" }] } }), /项目/);
  assert.throws(() => validateTicket({ ...body, details: { applications: [{ ...application, purpose: "" }] } }), /用途说明/);
});

test("用户信息变更限制三个字段，旧资源工单仍可读取原四字段提交格式", () => {
  assert.equal(validateTicket({ ...applicant, type: "cluster-user-change", items: [info] }).items[0].field, "状态");
  const quota = { ...info, field: "限额", volume: "home", requestedValue: "100 GB" };
  assert.throws(() => validateTicket({ ...applicant, type: "cluster-user-change", items: [quota] }), /只支持/);
  assert.equal(validateTicket({ ...applicant, items: [quota] }).items[0].field, "限额");
});

test("密码找回只收单个申请人且必须选择项目", () => {
  const body = { ...applicant, type: "polarion-password", details: { project: "项目A" } };
  assert.equal(validateTicket(body).details?.project, "项目A");
  assert.throws(() => validateTicket({ ...body, additionalApplicants: [applicant] }), /一位/);
  assert.throws(() => validateTicket({ ...body, details: {} }), /所在项目/);
  assert.throws(() => validateTicket({ ...body, items: [info] }), /一个/);
});

test("资源调整要求审批人，问题处理和工作处理各有独立必填项", () => {
  const resource = { ...applicant, type: "cluster-adjustment", details: { account: "test", description: "调整资源" } };
  assert.throws(() => validateTicket(resource), /审批人/);
  assert.equal(validateTicket({ ...resource, details: { ...resource.details, approver: "张三" } }).details?.approver, "张三");
  assert.equal(validateTicket({ ...resource, type: "cluster-problem" }).details?.description, "调整资源");
  const work = { ...applicant, type: "polarion-work", details: { project: "项目A", category: "其他问题", description: "故障描述" } };
  assert.equal(validateTicket(work).details?.category, "其他问题");
  assert.throws(() => validateTicket({ ...work, details: { ...work.details, applications: [application] } }), /一个/);
});

test("后台配置去除首尾空格并拒绝重复和无效列表", () => {
  assert.deepEqual(validateTicketOptions({ polarionProjects: [" 项目A "], polarionCategories: [], clusterApprovers: ["张三"] }).polarionProjects, ["项目A"]);
  assert.throws(() => validateTicketOptions({ polarionProjects: ["项目A", " 项目A "], polarionCategories: [], clusterApprovers: [] }), /重复/);
  assert.throws(() => validateTicketOptions({ polarionProjects: "项目A", polarionCategories: [], clusterApprovers: [] }), /列表/);
});

test("图片按内容识别，限制数量大小并拒绝伪装图片", async () => {
  const png = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0])], "截图.png", { type: "image/png" });
  assert.equal((await readTicketImages([png, png, png]))[0].contentType, "image/png");
  await assert.rejects(readTicketImages([png, png, png, png]), /3 张/);
  await assert.rejects(readTicketImages([new File(["<svg/>"], "image.png", { type: "image/png" })]), /图片格式/);
  await assert.rejects(readTicketImages([new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.png")]), /5 MB/);
});

test("工号查询在编号留空时列出摘要，有编号时仍精确查询", () => {
  const employeeId = "00042";
  assert.deepEqual(parseTicketLookup({ employeeId: " 00042 ", type: "opinion-access" }), { mode: "list", employeeId, type: "opinion-access", page: 1 });
  assert.deepEqual(parseTicketLookup({ employeeId, type: "polarion-user", trackingCode: "" }), { mode: "list", employeeId, type: "polarion-user", page: 1 });
  assert.deepEqual(parseTicketLookup({ employeeId, type: "cluster-resource", trackingCode: "   ", page: 2 }), { mode: "list", employeeId, type: "cluster-resource", page: 2 });
  assert.deepEqual(parseTicketLookup({ employeeId, type: "polarion-user", trackingCode: " abc " }), { mode: "ticket", employeeId, type: "polarion-user", trackingCode: "abc" });
  assert.equal(parseTicketLookup({ employeeId, trackingCode: "abc", page: 0 }).mode, "ticket");
  assert.throws(() => parseTicketLookup({ employeeId: "   ", type: "opinion-access" }), /工号必填/);
  assert.throws(() => parseTicketLookup({ employeeId: 42, type: "opinion-access" }), /工号必填/);
  assert.throws(() => parseTicketLookup({ type: "opinion-access" }), /工号必填/);
  assert.throws(() => parseTicketLookup({ employeeId, type: "missing" }), /工单类型/);
  assert.throws(() => parseTicketLookup({ employeeId, type: "opinion-access", trackingCode: 100 }), /查询编号/);
  assert.throws(() => parseTicketLookup({ employeeId, type: "opinion-access", trackingCode: null }), /查询编号/);
  assert.throws(() => parseTicketLookup({ employeeId, type: "opinion-access", page: 0 }), /页码无效/);
  assert.throws(() => parseTicketLookup({ employeeId, type: "opinion-access", page: "1" }), /页码无效/);
  assert.throws(() => parseTicketLookup({ employeeId, type: "opinion-access", page: 1.5 }), /页码无效/);
  assert.throws(() => parseTicketLookup({ employeeId, type: "opinion-access", page: Number.MAX_SAFE_INTEGER }), /页码无效/);
  assert.throws(() => parseTicketLookup({ employeeId: "1".repeat(61), type: "opinion-access" }), /工号/);
  assert.throws(() => parseTicketLookup({ employeeId, type: "opinion-access", trackingCode: "a".repeat(101) }), /查询编号/);
});

test("提交回执只接受非空查询编号，缺编号或非 JSON 成功响应视为结果未确认", async () => {
  assert.equal(trackingCodeFrom({ trackingCode: " abc " }), "abc");
  assert.equal(trackingCodeFrom({ trackingCode: "" }), "");
  assert.equal(await readTicketSubmitResponse(new Response(JSON.stringify({ trackingCode: "code-1" }), { status: 201 })), "code-1");
  await assert.rejects(readTicketSubmitResponse(new Response(JSON.stringify({ id: "x" }), { status: 201 })), new RegExp(TICKET_RESULT_UNKNOWN));
  await assert.rejects(readTicketSubmitResponse(new Response("<html>bad gateway</html>", { status: 201 })), new RegExp(TICKET_RESULT_UNKNOWN));
  await assert.rejects(readTicketSubmitResponse(new Response(JSON.stringify({ error: "当前工号不在允许提单的名单中" }), { status: 400 })), /名单/);
  await assert.rejects(readTicketSubmitResponse(new Response("proxy error", { status: 502 })), /无法识别/);
});

test("提单接口不把数据库内部异常原文返回给用户", () => {
  assert.equal(publicTicketSubmitError(new Error("申请人姓名长度须为 1-60 个字符")), "申请人姓名长度须为 1-60 个字符");
  assert.equal(publicTicketSubmitError(new SyntaxError("Unexpected token")), "工单内容无效");
  assert.equal(publicTicketSubmitError(new Error("duplicate key value violates unique constraint")), "提交失败，请稍后重试");
  assert.equal(publicTicketSubmitError(new Error("connect ECONNREFUSED 127.0.0.1:5432")), "提交失败，请稍后重试");
});

test("各工单的导出工作表匹配实际内容", () => {
  assert.ok(exportDefinition("tickets", "cluster-account").sheets.some(sheet => sheet.key === "items"));
  assert.ok(!exportDefinition("tickets", "cluster-account").sheets.some(sheet => sheet.key === "applicants"));
  assert.ok(exportDefinition("tickets", "polarion-user").sheets.some(sheet => sheet.key === "applicants"));
  assert.ok(!exportDefinition("tickets", "polarion-work").sheets.some(sheet => sheet.key === "items" || sheet.key === "applicants"));
});
