import test from 'node:test';
import assert from 'node:assert/strict';
import {historyFilters} from '../lib/processing-history';
test('处理历史筛选与排序只允许白名单字段',()=>{
 assert.deepEqual(historyFilters({type:'opinion-access',status:'已处理',sort:'type',order:'asc',page:'2'}),{type:'opinion-access',status:'已处理',sort:'type',column:'h.ticket_type',order:'asc',page:2});
 const f=historyFilters({type:'injected',status:'unknown',sort:'handled_at; DROP TABLE tickets',order:'asc; DELETE',page:'-3'});
 assert.equal(f.type,'');assert.equal(f.status,'');assert.equal(f.column,'h.handled_at');assert.equal(f.order,'desc');assert.equal(f.page,0);
 assert.equal(historyFilters({page:'NaN'}).page,0);assert.equal(historyFilters({page:'100000000'}).page,100000);
});
