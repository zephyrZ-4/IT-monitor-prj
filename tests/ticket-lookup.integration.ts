import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ensureSchema, pool } from "../lib/db";
import { decideTicket } from "../lib/opinion-keys";
import { executeTicketLookup, listTicketSummaries, lookupTicket, TICKET_SUMMARY_PAGE_SIZE } from "../lib/tickets";

function uuid(prefix: string, n: number) {
  return `${prefix}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
}

function stampOf(row: { created_at: Date | string; status: string }) {
  return `${new Date(row.created_at).toISOString()}|${row.status}`;
}

async function insert(id: string, employeeId: string, type: string, tracking: string, createdAt: string, status = "待处理") {
  await pool().query(
    `INSERT INTO tickets (id,tracking_code,applicant_name,employee_id,submitted_ip,ticket_type,status,created_at,details)
     VALUES ($1,$2,'查询测试',$3,'integration-test',$4,$5,$6,'{}')`,
    [id, tracking, employeeId, type, status, createdAt],
  );
}

async function main() {
  assert.match(process.env.DB_NAME || "", /^cluster_monitor_test_/, "必须使用独立测试数据库");
  await ensureSchema();
  const prefix = randomUUID().slice(0, 8);
  const stamp = prefix;
  const suffix = String(100000 + Number.parseInt(prefix.slice(0, 5), 16) % 900000).padStart(6, "0");
  const employee = `000${suffix}`;
  const plain = suffix;
  const extraEmployee = `EXTRA-${stamp}`;
  const ids: string[] = [];
  const tie = "2026-01-01T00:00:00.000Z";
  try {
    for (let n = 1; n <= 21; n += 1) {
      const id = uuid(prefix, n);
      ids.push(id);
      const created = n <= 2 ? tie : new Date(Date.parse(tie) + (n - 2) * 1000).toISOString();
      await insert(id, employee, "opinion-access", `track-${stamp}-${n}`, created, n === 2 ? "已处理" : "待处理");
    }
    const polarionOlder = uuid(prefix, 40);
    const historical = uuid(prefix, 41);
    const multi = uuid(prefix, 42);
    const unpadded = uuid(prefix, 43);
    ids.push(polarionOlder, historical, multi, unpadded);
    await insert(polarionOlder, employee, "polarion-user", `track-${stamp}-polarion`, "2026-03-01T00:00:00.000Z");
    await insert(historical, employee, "cluster-resource", `track-${stamp}-history`, "2024-06-01T00:00:00.000Z");
    await insert(multi, employee, "polarion-user", `track-${stamp}-multi`, "2026-03-03T00:00:00.000Z", "处理中");
    await insert(unpadded, plain, "opinion-access", `track-${stamp}-plain`, "2026-04-01T00:00:00.000Z");
    await pool().query(
      "INSERT INTO ticket_additional_applicants (ticket_id,position,applicant_name,employee_id) VALUES ($1,2,'追加申请人',$2)",
      [multi, extraEmployee],
    );

    for (const trackingCode of [undefined, "", "   "]) {
      const result = await executeTicketLookup({ employeeId: ` ${employee} `, type: "opinion-access", ...(trackingCode === undefined ? {} : { trackingCode }) });
      assert.equal(result.status, 200);
      assert.equal(result.headers?.["Cache-Control"], "no-store");
      const body = result.body as { rows: Array<{ created_at: Date; ticket_type: string; status: string }>; page: number; hasNext: boolean };
      assert.equal(body.page, 1);
      assert.equal(body.hasNext, true);
      assert.equal(body.rows.length, TICKET_SUMMARY_PAGE_SIZE);
      assert.equal(body.rows[0].ticket_type, "opinion-access");
      assert.equal(new Date(body.rows[0].created_at).toISOString(), new Date(Date.parse(tie) + 19 * 1000).toISOString());
      assert.equal(stampOf(body.rows[body.rows.length - 1]), `${tie}|已处理`);
      for (const row of body.rows) assert.deepEqual(Object.keys(row).sort(), ["created_at", "status", "ticket_type"]);
    }

    const page2 = await listTicketSummaries(employee, "opinion-access", 2);
    assert.equal(page2.page, 2);
    assert.equal(page2.hasNext, false);
    assert.equal(page2.rows.length, 1);
    assert.equal(stampOf(page2.rows[0]), `${tie}|待处理`);
    const page1 = await listTicketSummaries(employee, "opinion-access", 1);
    const seen = new Set([...page1.rows, ...page2.rows].map(stampOf));
    assert.equal(seen.size, 21);
    const blankPage = await executeTicketLookup({ employeeId: employee, type: "opinion-access", trackingCode: "", page: 3 });
    assert.equal(blankPage.status, 200);
    assert.deepEqual((blankPage.body as { rows: unknown[] }).rows, []);

    const polarion = await listTicketSummaries(employee, "polarion-user", 1);
    assert.deepEqual(polarion.rows.map(row => row.status), ["处理中", "待处理"]);
    assert.ok(polarion.rows.every(row => row.ticket_type === "polarion-user"));
    const cluster = await listTicketSummaries(employee, "cluster-resource", 1);
    assert.equal(cluster.rows.length, 1);
    assert.equal(cluster.rows[0].ticket_type, "cluster-resource");
    const padded = await listTicketSummaries(employee, "opinion-access", 1);
    const unpaddedList = await listTicketSummaries(plain, "opinion-access", 1);
    assert.equal(padded.rows.length, TICKET_SUMMARY_PAGE_SIZE);
    assert.equal(unpaddedList.rows.length, 1);
    const added = await executeTicketLookup({ employeeId: extraEmployee, type: "polarion-user" });
    assert.deepEqual((added.body as { rows: unknown[] }).rows, []);
    const firstApplicant = await lookupTicket(`track-${stamp}-multi`, employee, "polarion-user");
    assert.equal(firstApplicant?.status, "处理中");
    assert.equal(await lookupTicket(`track-${stamp}-multi`, extraEmployee, "polarion-user"), null);

    const history = await executeTicketLookup({ employeeId: employee, type: "cluster-resource", trackingCode: `track-${stamp}-history` });
    assert.equal(history.status, 200);
    assert.equal((history.body as { ticket_type: string }).ticket_type, "cluster-resource");
    assert.equal(history.headers, undefined);
    const missing = await executeTicketLookup({ employeeId: employee, type: "opinion-access", trackingCode: `missing-${stamp}` });
    assert.equal(missing.status, 404);
    assert.match((missing.body as { error: string }).error, /未找到对应工单/);

    const beforeKey = await executeTicketLookup({ employeeId: employee, type: "opinion-access", trackingCode: `track-${stamp}-2` });
    assert.equal((beforeKey.body as { access_key: string | null }).access_key, null);
    const admin = (await pool().query<{ id: string }>("SELECT id::text AS id FROM admins LIMIT 1")).rows[0].id;
    await decideTicket(uuid(prefix, 2), "已处理", "批准", admin, 1);
    const approved = await lookupTicket(`track-${stamp}-2`, employee, "opinion-access");
    assert.match(approved.access_key, /^[A-Z0-9]{8}$/);
    const hidden = await listTicketSummaries(employee, "opinion-access", 1);
    const approvedRow = hidden.rows.find(row => row.status === "已处理");
    assert.ok(approvedRow);
    assert.equal(Object.hasOwn(approvedRow, "access_key"), false);
    assert.equal(Object.hasOwn(approvedRow, "tracking_code"), false);
    console.log("ticket lookup by employee id passed");
  } finally {
    if (ids.length) {
      await pool().query("DELETE FROM ticket_processing_history WHERE ticket_id = ANY($1::uuid[])", [ids]);
      await pool().query("DELETE FROM opinion_keys WHERE ticket_id = ANY($1::uuid[])", [ids]);
      await pool().query("DELETE FROM ticket_additional_applicants WHERE ticket_id = ANY($1::uuid[])", [ids]);
      await pool().query("DELETE FROM tickets WHERE id = ANY($1::uuid[])", [ids]);
    }
    await pool().end();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
