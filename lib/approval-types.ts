export const approvalModes = {
  none: "无需审批",
  offline: "线下审批",
  online: "在线审批",
} as const;

export const APPROVER_PASSWORD_MIN_LENGTH = 6;
export const APPROVER_PASSWORD_MAX_LENGTH = 128;

export type ApprovalMode = keyof typeof approvalModes;
export type ApprovalState = "none" | "offline" | "pending" | "approved" | "rejected";
export const approvalStates: Record<ApprovalState, string> = {
  none: "无需审批", offline: "线下审批", pending: "待审批", approved: "审批通过", rejected: "审批驳回",
};
export const approvalBlocksProcessing = (state: ApprovalState) => state === "pending" || state === "rejected";

export type ApprovalOption = { value: string; name: string };
export type PublicApproval = { mode: ApprovalMode; options: ApprovalOption[] };
export type ApproverAccount = { id: string; username: string; name: string; enabled: boolean };
export type ApprovalPolicy = { mode: ApprovalMode; offlineNames: string[]; approverIds: string[] };
export type ApprovalEvent = {
  id: string;
  action: "assigned" | "reassigned" | "approved" | "rejected";
  approver_name: string;
  actor_name: string;
  note: string;
  created_at: Date;
};

export function isApprovalMode(value: unknown): value is ApprovalMode {
  return typeof value === "string" && Object.hasOwn(approvalModes, value);
}

export function isApproverId(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n;
}
