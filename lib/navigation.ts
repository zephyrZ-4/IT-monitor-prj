export const analysisSections = [
  { href: "/analysis", label: "分析总览", icon: "▥" },
  { href: "/analysis/projects", label: "项目与部门", icon: "▦" },
  { href: "/analysis/rankings", label: "账号排行与异常", icon: "↕" },
  { href: "/analysis/changes", label: "历史变化", icon: "▤" },
  { href: "/analysis/activity", label: "账号用量活跃度", icon: "▧" },
] as const;

export const ticketMenuGroups = [
  {
    id: "cluster",
    label: "集群",
    icon: "◫",
    links: [
      { href: "/tickets/cluster/user-change", label: "用户信息变更", icon: "♙", pending: true },
      { href: "/tickets/cluster/account-application", label: "账号申请", icon: "＋", pending: true },
      { href: "/tickets/new", label: "资源调整", icon: "▤", pending: false },
    ],
  },
  {
    id: "polarion",
    label: "Polarion",
    icon: "▦",
    links: [
      { href: "/tickets/polarion", label: "用户申请", icon: "♙", pending: false },
      { href: "/tickets/polarion/password-recovery", label: "密码找回", icon: "⚿", pending: true },
      { href: "/tickets/polarion/work-handling", label: "工作处理", icon: "☑", pending: true },
    ],
  },
] as const;
