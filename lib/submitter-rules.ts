import type { PoolClient } from "pg";
import { ensureSchema, pool } from "@/lib/db";
import type { TicketType } from "@/lib/ticket-types";

export type Submitter = { employeeId: string; name: string };
export type SubmitterRule = { restricted: boolean; people: Submitter[] };

export function validateSubmitterRule(value: unknown): SubmitterRule {
  const input = value as Partial<SubmitterRule> | null;
  if (!input || typeof input.restricted !== "boolean" || !Array.isArray(input.people) || input.people.length > 1000) {
    throw new Error("名单配置无效，最多录入 1000 人");
  }
  const employees = new Set<string>();
  const people = input.people.map(person => {
    const employeeId = typeof person?.employeeId === "string" ? person.employeeId.trim() : "";
    const name = typeof person?.name === "string" ? person.name.trim() : "";
    if (!employeeId || !name || employeeId.length > 60 || name.length > 60) throw new Error("姓名和工号均须为 1–60 个字符");
    if (employees.has(employeeId)) throw new Error("同一工单类型的工号不可重复");
    employees.add(employeeId);
    return { employeeId, name };
  });
  if (input.restricted && !people.length) throw new Error("限制提单时，请至少录入一位人员");
  return { restricted: input.restricted, people };
}

export async function listSubmitterRules() {
  await ensureSchema();
  return (await pool().query<SubmitterRule & { ticket_type: TicketType }>(
    "SELECT ticket_type,restricted,people FROM ticket_submitter_rules",
  )).rows;
}

export async function saveSubmitterRule(type: TicketType, value: unknown) {
  const rule = validateSubmitterRule(value);
  await ensureSchema();
  await pool().query(`INSERT INTO ticket_submitter_rules(ticket_type,restricted,people) VALUES($1,$2,$3::jsonb)
    ON CONFLICT(ticket_type) DO UPDATE SET restricted=EXCLUDED.restricted,people=EXCLUDED.people`,
  [type, rule.restricted, JSON.stringify(rule.people)]);
}

export async function checkSubmitter(db: PoolClient, type: TicketType, employeeId: string, name: string) {
  const { rows: [rule] } = await db.query<{ allowed: boolean }>(`SELECT NOT restricted OR
    people @> jsonb_build_array(jsonb_build_object('employeeId',$2::text,'name',$3::text)) AS allowed
    FROM ticket_submitter_rules WHERE ticket_type=$1 FOR SHARE`, [type, employeeId, name]);
  if (rule && !rule.allowed) throw new Error("此类工单仅限指定人员提交，请核对姓名和工号或联系管理员");
}
