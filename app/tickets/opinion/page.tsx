import { Shell } from "@/components/shell";
import { TicketForm } from "@/components/ticket-form";
import { publicApproval } from "@/lib/approval-settings";

export const dynamic = "force-dynamic";

export default async function OpinionTicket() {
  return <Shell title="意见填写工单" subtitle="管理员处理后发放意见填写密钥">
    <div className="notice">请保存工单查询编号。密钥发放后，用查询编号和工号查看 8 位密钥及剩余次数。</div>
    <TicketForm type="opinion-access" approval={await publicApproval("opinion-access")}/>
  </Shell>;
}
