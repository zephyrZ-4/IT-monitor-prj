import {ensureSchema,pool} from './db';
import {isTicketType,ticketStatuses} from './ticket-types';
export function historyFilters(input:Record<string,unknown>){
 const sorts={time:'h.handled_at',type:'h.ticket_type',applicant:'h.applicant_name',status:'h.status'} as const;
 const sort=typeof input.sort==='string'&&Object.hasOwn(sorts,input.sort)?input.sort as keyof typeof sorts:'time';
 return {type:isTicketType(input.type)?input.type:'',status:ticketStatuses.find(s=>s===input.status)||'',sort,order:input.order==='asc'?'asc':'desc',page:Math.max(0,Math.min(100000,Math.floor(Number(input.page)||0))),column:sorts[sort]};
}
export async function processingHistory(input:Record<string,unknown>){
 await ensureSchema();const f=historyFilters(input),values=[f.type,f.status],where="($1='' OR h.ticket_type=$1) AND ($2='' OR h.status=$2)";
 const [count,rows]=await Promise.all([
  pool().query(`SELECT count(*)::int n FROM ticket_processing_history h WHERE ${where}`,values),
  pool().query(`SELECT h.*,a.username FROM ticket_processing_history h LEFT JOIN admins a ON a.id=h.handled_by WHERE ${where} ORDER BY ${f.column} ${f.order},h.id ${f.order} LIMIT 50 OFFSET $3`,[...values,f.page*50])
 ]);return {filters:f,total:count.rows[0].n as number,rows:rows.rows};
}
