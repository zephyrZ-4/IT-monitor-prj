import { ticketCategoryEntries, ticketTypeEntries } from "@/lib/ticket-types";

export type TicketTypeOption = { id: string; label: string; category: string; categoryLabel: string };

export function builtinTicketTypeOptions(): TicketTypeOption[] {
  const categoryLabel = Object.fromEntries(ticketCategoryEntries.map(([id, entry]) => [id, entry.label]));
  return ticketTypeEntries.filter(([, entry]) => !entry.legacy).map(([id, entry]) => ({
    id, label: entry.label, category: entry.category, categoryLabel: categoryLabel[entry.category] ?? entry.category,
  }));
}

export function ActiveTicketTypeOptions({ options = builtinTicketTypeOptions() }: { options?: TicketTypeOption[] }) {
  const groups = [...new Map(options.map(item => [item.category, item.categoryLabel])).entries()];
  return groups.map(([category, label]) => <optgroup key={category} label={label}>
    {options.filter(item => item.category === category).map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
  </optgroup>);
}
