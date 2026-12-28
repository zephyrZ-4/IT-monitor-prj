import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { importBatch } from "../lib/import-service";
import { ensureSchema, pool } from "../lib/db";
import { dashboard, userDetail, ticketDetail, tickets, ticketExportRecords } from "../lib/data";
import { createTicket, lookupTicket, validateTicket } from "../lib/tickets";
import { ticketSettings } from "../lib/ticket-settings";
import { readTicketImages } from "../lib/ticket-images";
import { buildExport, parseExportRequest } from "../lib/export-service";
import { ticketListFilter } from "../lib/ticket-list";

const headers = ["用户账号", "用户名称", "用户类型", "所属部门", "权限组", "组内角色", "默认集群", "设计主机", "手机号", "邮箱", "创建时间", "状态", "备注"];

async function software(accounts: string[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("用户数据");
  sheet.addRow(headers);
  for (const account of accounts) sheet.addRow([account, `测试${account}`, "普通", "测试部门", "", "", "", "", "", "", "2026-10-14", "正常", `使用人${account}`]);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

function usage(alphaGiB: number): Buffer {
  const head = ["类型", "卷", "Storage VM", "qtree", "用户", "组", "已用空间软限制百分比", "已用空间硬限制百分比", "已用总空间", "已用文件软限制百分比", "已用文件硬限制百分比", "已用总空间"];
  const row = (volume: string, account: string, percent: string, bytes: number) => ["user", volume, "svm_nfs", "-", account, "-", "", percent, String(bytes), "", "", "0"].join(",");
  const rows = [row("data", "alpha", String(Math.round(alphaGiB / 2048 * 100)), alphaGiB * 1024 ** 3), row("home", "alpha", "20", 10 * 1024 ** 3)];
  if (alphaGiB === 20) rows.push(row("data", "beta", "0", 0), row("home", "beta", "0", 0));
  return Buffer.from(["报告:,配额报告", "已生成:,2026年10月14日 10:00", "集群:,TEST", "", head.join(","), ...rows].join("\n"), "utf8");
}

function rules(): Buffer {
  const head = ["类型", "卷", "Storage VM", "qtree", "用户", "组", "空间硬限制", "文件硬限制"];
  const row = (volume: string, account: string, bytes: number) => ["user", volume, "svm_nfs", "-", account, "-", String(bytes), ""].join(",");
  return Buffer.from(["报告:,配额规则", "已生成:,2026年10月14日 10:00", "集群:,TEST", "", head.join(","), row("home", "所有用户", 50 * 1024 ** 3), row("data", "所有用户", 1024 ** 4), row("data", "alpha", 2 * 1024 ** 4)].join("\n"), "utf8");
}

async function main() {
  await ensureSchema();
  const admin = await pool().query("SELECT id::text FROM admins LIMIT 1");
  const adminId = admin.rows[0].id as string;
  const ruleFile = { name: "rules.csv", bytes: rules() };
  const makeFiles = async (accounts: string[], amount: number) => ({ software: { name: "users.xlsx", bytes: await software(accounts) }, usage: { name: "usage.csv", bytes: usage(amount) }, rules: ruleFile });
  const firstFiles = await makeFiles(["alpha", "beta"], 20);
  const first = await importBatch(firstFiles, adminId);
  assert.equal(first.duplicate, false);
  const repeated = await importBatch(firstFiles, adminId);
  assert.equal(repeated.duplicate, true);
  for (const amount of [30, 40, 50]) await importBatch(await makeFiles(["alpha"], amount), adminId);
  const state = await pool().query("SELECT missing_streak,deleted FROM account_state WHERE account='beta'");
  assert.deepEqual(state.rows[0], { missing_streak: 3, deleted: true });
  const current = await dashboard();
  assert.equal(current.stats.users, 1);
  assert.equal(current.users[0].data_limit, String(2 * 1024 ** 4));
  assert.equal(current.users[0].data_used, String(50 * 1024 ** 3));
  const detail = await userDetail("alpha");
  assert.equal(detail?.history.length, 4);
  const input = validateTicket({ applicantName: "测试申请人", employeeId: "T-1001", items: [{ account: "alpha", field: "限额", volume: "data", requestedValue: "3 TB", reason: "项目需要" }] });
  const ticket = await createTicket(input, "integration-test");
  const found = await lookupTicket(ticket.trackingCode, "T-1001");
  assert.equal(found?.status, "待处理");
  const afterTicket = await dashboard();
  assert.equal(afterTicket.users[0].data_limit, String(2 * 1024 ** 4));
  const initialSettings = await ticketSettings();
  assert.deepEqual(initialSettings.options.polarionProjects, []);
  assert.deepEqual(initialSettings.options.clusterApprovers, ["张三"]);
  assert.equal(initialSettings.options.polarionCategories.length, 8);
  const options = { ...initialSettings.options, polarionProjects: ["项目A"] };
  await pool().query("UPDATE ticket_settings SET options=$1 WHERE id=1", [JSON.stringify(options)]);
  const applicant = { applicantName: "测试提单人", employeeId: "0001" };
  const png = new File([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3ioAAAAASUVORK5CYII=", "base64")], "测试截图.png", { type: "image/png" });
  const images = await readTicketImages([png]);
  const work = await createTicket(validateTicket({ ...applicant, type: "polarion-work", details: { project: "项目A", category: "其他问题", description: "故障描述" } }), "unknown", images);
  const workDetail = await ticketDetail(work.id);
  assert.equal(workDetail?.images.length, 1);
  assert.equal(workDetail?.ticket.details.description, "故障描述");
  assert.equal((await lookupTicket(work.trackingCode, "0001", "polarion-work"))?.status, "待处理");
  assert.equal(await lookupTicket(work.trackingCode, "wrong", "polarion-work"), null);
  assert.equal(await lookupTicket(work.trackingCode, "0001", "polarion-password"), null);
  const password = await createTicket(validateTicket({ ...applicant, type: "polarion-password", details: { project: "项目A" } }), "unknown");
  assert.equal((await ticketDetail(password.id))?.ticket.details.project, "项目A");
  const accounts = await createTicket(validateTicket({ ...applicant, type: "cluster-account", details: { applications: Array.from({ length: 10 }, (_, index) => ({ name: "姓名" + index, project: "测试部门", actualUser: "使用人" + index, purpose: "项目开发需要" })) } }), "unknown");
  assert.equal((await tickets(ticketListFilter({ type: "cluster-account" }))).rows[0].item_count, 10);
  assert.equal((await ticketDetail(accounts.id))?.ticket.details.applications?.length, 10);
  const change = await createTicket(validateTicket({ ...applicant, type: "cluster-user-change", items: [{ account: "alpha", field: "状态", requestedValue: "停用", reason: "项目结束" }] }), "unknown");
  assert.equal((await ticketDetail(change.id))?.items[0].field, "状态");
  const resource = await createTicket(validateTicket({ ...applicant, type: "cluster-adjustment", details: { account: "alpha", approver: "张三", description: "调整资源" } }), "unknown", images);
  assert.equal((await ticketDetail(resource.id))?.ticket.details.approver, "张三");
  await createTicket(validateTicket({ ...applicant, type: "cluster-problem", details: { account: "alpha", description: "问题描述" } }), "unknown");
  const polarion = await createTicket(validateTicket({ ...applicant, type: "polarion-user", additionalApplicants: [{ applicantName: "第二人", employeeId: "0002" }] }), "unknown");
  assert.equal((await ticketDetail(polarion.id))?.applicants.length, 2);
  const beforeInvalid = (await tickets(ticketListFilter({}))).total;
  await assert.rejects(createTicket(validateTicket({ ...applicant, type: "polarion-password", details: { project: "未配置项目" } }), "unknown"), /配置/);
  await assert.rejects(createTicket(validateTicket({ ...applicant, type: "cluster-account", details: { applications: [{ name: "姓名", project: "不存在项目", actualUser: "使用人", purpose: "项目开发需要" }] } }), "unknown"), /最新/);
  assert.equal((await tickets(ticketListFilter({}))).total, beforeInvalid);
  const exported = await ticketExportRecords(ticketListFilter({}), { items: true, applicants: true });
  assert.equal(exported.items.filter(item => item.ticket_type === "cluster-account").length, 10);
  assert.equal(exported.applicants.length, 2);
  const sheet = await buildExport(parseExportRequest({ view: "tickets", query: {}, columns: { tickets: ["code", "type", "description", "approver", "images"], items: ["code", "name", "project", "actualUser", "purpose"], applicants: ["code", "applicant", "employee"] } }));
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(new Uint8Array(sheet.bytes).buffer);
  assert.equal(book.worksheets.length, 4);
  assert.ok(JSON.stringify(book.getWorksheet("工单列表")?.getSheetValues()).includes("故障描述"));
  await pool().query("UPDATE ticket_settings SET options=$1 WHERE id=1", [JSON.stringify({ ...options, polarionProjects: [] })]);
  assert.equal((await ticketDetail(work.id))?.ticket.details.project, "项目A");
  assert.equal((await lookupTicket(ticket.trackingCode, "T-1001"))?.status, "待处理");
  assert.equal((await dashboard()).users[0].data_limit, String(2 * 1024 ** 4));
  await pool().query(`INSERT INTO tickets (id, tracking_code, applicant_name, employee_id, ticket_type)
    SELECT gen_random_uuid(), 'page-test-' || n, '分页测试', '0001', 'polarion-user'
    FROM generate_series(1,105) n`);
  const polarionFilter = ticketListFilter({ category: "polarion", status: "待处理" });
  const firstPage = await tickets(polarionFilter);
  const lastPage = await tickets(polarionFilter, 99);
  assert.equal(firstPage.total, 108);
  assert.equal(firstPage.rows.length, 20);
  assert.equal(lastPage.page, 6);
  assert.equal(lastPage.rows.length, 8);
  assert.ok(lastPage.rows.every(row => !firstPage.rows.some(first => first.id === row.id)));
  const filteredExport = await ticketExportRecords(polarionFilter, { items: true, applicants: true });
  assert.equal(filteredExport.rows.length, firstPage.total);
  assert.equal(filteredExport.items.length, 0);
  assert.ok(filteredExport.rows.every(row => row.ticket_type.startsWith("polarion-")));
  console.log("Isolated database integration passed: old/new tickets, configured choices, image persistence, lookup, exports and unchanged imported data.");
  await pool().end();
}

main().catch(async (error) => { console.error(error); await pool().end(); process.exitCode = 1; });
