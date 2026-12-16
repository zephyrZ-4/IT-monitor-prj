import { ticketCategoryEntries, ticketTypesForCategory } from "@/lib/ticket-types";

export function ActiveTicketTypeOptions() {
  return ticketCategoryEntries.map(([category, group]) => <optgroup key={category} label={group.label}>
    {ticketTypesForCategory(category).filter(([, entry]) => !entry.legacy).map(([key, entry]) => <option key={key} value={key}>{entry.label}</option>)}
  </optgroup>);
}
