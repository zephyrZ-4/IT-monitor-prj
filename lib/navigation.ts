import { ticketCategoryEntries, ticketTypesForCategory } from "@/lib/ticket-types";

export const analysisSections = [
  { href: "/analysis", label: "分析总览", icon: "▥" },
  { href: "/analysis/projects", label: "项目与部门", icon: "▦" },
  { href: "/analysis/rankings", label: "账号排行与异常", icon: "↕" },
  { href: "/analysis/changes", label: "历史变化", icon: "▤" },
  { href: "/analysis/activity", label: "账号用量活跃度", icon: "▧" },
] as const;

export const ticketMenuGroups = ticketCategoryEntries.map(([id, category]) => ({
  id, ...category,
  links: ticketTypesForCategory(id).filter(([, entry]) => !entry.legacy).map(([, { href, label, icon }]) => ({ href, label, icon })),
}));

export type TicketMenuGroup = { id: string; label: string; icon: string; links: { href: string; label: string; icon: string }[] };

export const polarionSections = [
  { href: "/polarion/procedure", label: "验证规程", icon: "▤" },
  { href: "/polarion/opinions", label: "意见填写", icon: "✎" },
  { href: "/polarion/experts", label: "批量增加专家", icon: "♙" },
] as const;
