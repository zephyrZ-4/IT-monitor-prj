"use client";

import Link from "next/link";
import { useState } from "react";
import { ticketCategoryEntries, ticketDisplayStatuses, ticketTypeEntries } from "@/lib/ticket-types";
import { ticketListFilter, type TicketListFilter } from "@/lib/ticket-list";
import type { lookupTicketTypes } from "@/lib/ticket-catalog";

type LookupCatalog = Awaited<ReturnType<typeof lookupTicketTypes>>;

export function TicketListFilters({ initialFilter, catalog }: { initialFilter: TicketListFilter; catalog?: LookupCatalog }) {
  const [filter, setFilter] = useState(initialFilter);
  const categories = catalog?.categories ?? ticketCategoryEntries.map(([id, entry]) => ({ id, label: entry.label }));
  const types = catalog?.types ?? ticketTypeEntries.map(([id, entry]) => ({ id, label: entry.label, category: entry.category, legacy: entry.legacy }));
  const visibleTypes = filter.category ? types.filter(item => item.category === filter.category) : types;

  return <form action="/admin/tickets" className="card ticket-list-filters">
    <div className="card-body">
      <div className="form-fields">
        <label className="field"><span>工单大类</span>
          <select className="select" name="category" value={filter.category} onChange={event => setFilter(ticketListFilter({ ...filter, category: event.target.value, type: "" }))}>
            <option value="">全部大类</option>
            {categories.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
          </select>
        </label>
        <label className="field"><span>工单类型</span>
          <select className="select" name="type" value={filter.type} onChange={event => setFilter(ticketListFilter({ ...filter, type: event.target.value }))}>
            <option value="">全部类型</option>
            {visibleTypes.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
          </select>
        </label>
        <label className="field"><span>工单状态</span>
          <select className="select" name="status" value={filter.status} onChange={event => setFilter(ticketListFilter({ ...filter, status: event.target.value }))}>
            <option value="">全部状态</option>
            {ticketDisplayStatuses.map(status => <option key={status} value={status}>{status}</option>)}
          </select>
        </label>
      </div>
      <div className="toolbar">
        <button className="btn primary" type="submit">筛选</button>
        <Link className="btn" href="/admin/tickets" onClick={() => setFilter(ticketListFilter({}))}>重置</Link>
      </div>
    </div>
  </form>;
}
