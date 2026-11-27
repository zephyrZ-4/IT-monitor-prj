import { Shell } from "@/components/shell";
import { TicketForm } from "@/components/ticket-form";
export default function OpinionTicket(){return <Shell title="意见填写工单" subtitle="提交申请后，由管理员批准并发放意见填写密钥"><div className="notice">请保存工单查询编号。批准后，用查询编号和工号查看 8 位密钥及剩余次数。</div><TicketForm type="opinion-access"/></Shell>;}
