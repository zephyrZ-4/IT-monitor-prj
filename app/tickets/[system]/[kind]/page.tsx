import { notFound } from "next/navigation";
import { ServiceTicketPage } from "@/components/service-ticket-page";
import { ticketTypeEntries } from "@/lib/ticket-types";

export default async function TicketPage({ params }: { params: Promise<{ system: string; kind: string }> }) {
  const { system, kind } = await params;
  const entry = ticketTypeEntries.find(([, ticket]) => ticket.href === `/tickets/${system}/${kind}`);
  if (!entry) notFound();
  return <ServiceTicketPage type={entry[0]}/>;
}
