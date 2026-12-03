import { Shell } from "@/components/shell";
import { TicketLookup } from "@/components/ticket-lookup";
import { isTicketType, ticketTypesForCategory } from "@/lib/ticket-types";

export default async function LookupPage({ searchParams }: { searchParams: Promise<{ type?: string | string[] }> }) {
  const { type } = await searchParams;
  const initialType = isTicketType(type) ? type : ticketTypesForCategory("cluster")[0][0];
  return <Shell title="工单查询" subtitle="输入工号查看近期工单，填写查询编号可查看单张工单的处理结果"><TicketLookup key={initialType} initialType={initialType}/></Shell>;
}
