import { ensureSchema, pool } from "@/lib/db";
import type { TicketOptions } from "@/lib/ticket-types";

export async function ticketSettings() {
  await ensureSchema();
  const result = await pool().query<{ options: TicketOptions; version: number }>("SELECT options,version FROM ticket_settings WHERE id=1");
  return result.rows[0];
}

export function validateTicketOptions(value: unknown): TicketOptions {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("工单配置无效");
  const input = value as Record<string, unknown>;
  const options = {} as TicketOptions;
  for (const key of ["polarionProjects", "polarionCategories", "clusterApprovers"] as const) {
    const list = input[key];
    if (!Array.isArray(list) || list.length > 1000) throw new Error("每个选项列表最多 1000 项");
    const names = list.map(item => {
      if (typeof item !== "string" || !item.trim() || item.trim().length > 200) throw new Error("每个选项须为 1–200 个字符");
      return item.trim();
    });
    if (new Set(names).size !== names.length) throw new Error("同一个列表中不能有重复选项");
    options[key] = names;
  }
  return options;
}
