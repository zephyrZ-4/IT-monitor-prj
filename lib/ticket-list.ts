import { isCategoryId, isTemplateId, isTicketType, ticketDisplayStatuses, ticketTypes, type TicketType } from "@/lib/ticket-types";

export type TicketListFilter = { category: string; type: string; status: string };

export function ticketListFilter(query: { category?: unknown; type?: unknown; status?: unknown }): TicketListFilter {
  const category = typeof query.category === "string" && isCategoryId(query.category) ? query.category : "";
  const type = typeof query.type === "string" && (isTicketType(query.type) || isTemplateId(query.type))
    && (!category || (isTicketType(query.type) ? ticketTypes[query.type].category === category : true))
    ? query.type : "";
  const status = ticketDisplayStatuses.find(value => value === query.status) ?? "";
  return { category: category || (isTicketType(type) ? ticketTypes[type].category : ""), type, status };
}

export function ticketListPage(value: unknown): number {
  const page = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : 1;
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

export function ticketListQuery(filter: TicketListFilter, page = 1): string {
  const query = new URLSearchParams();
  if (filter.category) query.set("category", filter.category);
  if (filter.type) query.set("type", filter.type);
  if (filter.status) query.set("status", filter.status);
  if (page > 1) query.set("page", String(page));
  return query.size ? "?" + query.toString() : "";
}
