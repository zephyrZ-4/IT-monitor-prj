export const ticketCategories = {
  cluster: { label: "集群", icon: "server" },
  polarion: { label: "Polarion", icon: "document" },
} as const;
export type TicketCategory = keyof typeof ticketCategories;

export const ticketTypes = {
  "opinion-access": { label: "意见填写工单", category: "polarion", href: "/tickets/opinion", icon: "edit", hasItems: false, legacy: false },
  "cluster-user-change": { label: "信息变更", category: "cluster", href: "/tickets/cluster/user-change", icon: "change", hasItems: true, legacy: false },
  "cluster-account": { label: "账号申请", category: "cluster", href: "/tickets/cluster/account-application", icon: "account", hasItems: false, legacy: false },
  "cluster-adjustment": { label: "资源调整", category: "cluster", href: "/tickets/new", icon: "resource", hasItems: false, legacy: false },
  "cluster-problem": { label: "问题处理", category: "cluster", href: "/tickets/cluster/problem-handling", icon: "issue", hasItems: false, legacy: false },
  "polarion-user": { label: "用户申请", category: "polarion", href: "/tickets/polarion", icon: "user", hasItems: false, legacy: false },
  "polarion-password": { label: "密码找回", category: "polarion", href: "/tickets/polarion/password-recovery", icon: "password", hasItems: false, legacy: false },
  "polarion-work": { label: "工作处理", category: "polarion", href: "/tickets/polarion/work-handling", icon: "work", hasItems: false, legacy: false },
  "cluster-resource": { label: "资源工单（历史）", category: "cluster", href: "/tickets/new", icon: "resource", hasItems: true, legacy: true },
} as const;

export type TicketType = keyof typeof ticketTypes;
export const defaultTicketType: TicketType = "cluster-resource";
export const MAX_POLARION_APPLICANTS = 10;
export const MAX_TICKET_IMAGES = 3;
export const MAX_TICKET_IMAGE_BYTES = 5 * 1024 * 1024;
export const TICKET_IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/gif";
export const DEFAULT_POLARION_CATEGORIES = ["刷意见", "修改受控文档", "修改无权限工作项", "新增流程配置", "修改流程配置", "工作项故障回退", "文档故障回退", "其他问题"];
export type TicketOptions = { polarionProjects: string[]; polarionCategories: string[]; clusterApprovers: string[] };
export type AccountApplication = { name: string; project: string; actualUser: string; purpose: string };
export type TicketDetails = { project?: string; category?: string; description?: string; account?: string; approver?: string; applications?: AccountApplication[] };

export function ticketSupportsImages(type: TicketType): boolean {
  return type === "polarion-work" || type === "cluster-adjustment" || type === "cluster-problem";
}
export const ticketStatuses = ["待处理", "处理中", "已处理", "已驳回"] as const;
export const ticketDisplayStatuses = [...ticketStatuses, "待审批", "审批驳回"] as const;
export const ticketTypeEntries = Object.entries(ticketTypes) as [TicketType, typeof ticketTypes[TicketType]][];
export const ticketCategoryEntries = Object.entries(ticketCategories) as [TicketCategory, typeof ticketCategories[TicketCategory]][];

export function ticketTypesForCategory(category: TicketCategory) {
  return ticketTypeEntries.filter(([, entry]) => entry.category === category);
}

export function isTicketId(value: string): boolean {
  return /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
}

export function isTicketType(value: unknown): value is TicketType {
  return typeof value === "string" && Object.hasOwn(ticketTypes, value);
}

export function isTemplateId(value: unknown): value is `tpl_${string}` {
  return typeof value === "string" && /^tpl_[a-f0-9]{12}$/.test(value);
}

export function isCategoryId(value: unknown): value is string {
  return typeof value === "string" && (Object.hasOwn(ticketCategories, value) || /^cat_[a-f0-9]{12}$/.test(value));
}

export function isConfigurableTicketType(value: unknown): value is string {
  return isTemplateId(value) || (isTicketType(value) && !ticketTypes[value].legacy);
}

export function ticketTypeLabel(value: unknown, labels?: Record<string, string>): string {
  if (typeof value === "string" && labels?.[value]) return labels[value];
  if (!isTicketType(value)) return "未知工单类型";
  const entry = ticketTypes[value];
  return ticketCategories[entry.category].label + " · " + entry.label;
}
