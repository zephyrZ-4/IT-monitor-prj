import { ServiceTicketPage } from "@/components/service-ticket-page";

export const dynamic = "force-dynamic";

export default async function NewTicket({ searchParams }: { searchParams: Promise<{ account?: string }> }) {
  const { account = "" } = await searchParams;
  return <ServiceTicketPage type="cluster-adjustment" initialAccount={account}/>;
}
