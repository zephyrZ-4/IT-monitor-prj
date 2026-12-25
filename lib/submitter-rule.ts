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
