"use client";

import Link from "next/link";
import { useState } from "react";
import { ticketCategoryEntries, ticketDisplayStatuses, ticketTypeEntries, ticketTypesForCategory } from "@/lib/ticket-types";
import { ticketListFilter, type TicketListFilter } from "@/lib/ticket-list";

export function TicketListFilters({ initialFilter }: { initialFilter: TicketListFilter }) {
  const [filter, setFilter] = useState(initialFilter);
  const types = filter.category ? ticketTypesForCategory(filter.category) : ticketTypeEntries;

  return <form action="/admin/tickets" className="card ticket-list-filters">
    <div className="card-body toolbar ticket-query">
      <label className="field"><span>工单大类</span>
        <select className="select" name="category" value={filter.category} onChange={event => setFilter(ticketListFilter({ ...filter, category: event.target.value, type: "" }))}>
          <option value="">全部大类</option>
          {ticketCategoryEntries.map(([key, entry]) => <option key={key} value={key}>{entry.label}</option>)}
        </select>
      </label>
      <label className="field"><span>工单类型</span>
        <select className="select" name="type" value={filter.type} onChange={event => setFilter(ticketListFilter({ ...filter, type: event.target.value }))}>
          <option value="">全部类型</option>
          {types.map(([key, entry]) => <option key={key} value={key}>{entry.label}</option>)}
        </select>
      </label>
      <label className="field"><span>工单状态</span>
        <select className="select" name="status" value={filter.status} onChange={event => setFilter(ticketListFilter({ ...filter, status: event.target.value }))}>
          <option value="">全部状态</option>
          {ticketDisplayStatuses.map(status => <option key={status} value={status}>{status}</option>)}
        </select>
      </label>
      <button className="btn primary" type="submit">筛选</button>
      <Link className="btn" href="/admin/tickets" onClick={() => setFilter(ticketListFilter({}))}>重置</Link>
    </div>
  </form>;
}
