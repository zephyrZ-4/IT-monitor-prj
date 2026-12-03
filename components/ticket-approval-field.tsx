import { useId } from "react";
import { approvalModes, type PublicApproval } from "@/lib/approval-types";

export function TicketApprovalField({ approval }: { approval: PublicApproval }) {
  const hintId = useId();
  if (approval.mode === "none") return null;
  const available = approval.options.length > 0;
  return <section className={`card ticket-approval ticket-approval-${approval.mode}`} aria-label={approvalModes[approval.mode]}>
    <div className="ticket-approval-message" id={hintId}>
      <h2>{approvalModes[approval.mode]}</h2>
      <p>{approval.mode === "online" ? "提交后由所选审批人在线审批，通过后交管理员处理。" : "请自行联系所选审批人，在线下完成审批。"}</p>
      {!available && <p>当前没有可用审批人，请联系管理员。</p>}
    </div>
    <label className="field ticket-approval-choice">
      <span>审批人 *</span>
      <select name="approvalCandidate" className="select" defaultValue="" disabled={!available} required aria-describedby={hintId}>
        <option value="" disabled>请选择一位审批人</option>
        {approval.options.map(option => <option key={option.value} value={option.value}>{option.name}</option>)}
      </select>
    </label>
  </section>;
}
