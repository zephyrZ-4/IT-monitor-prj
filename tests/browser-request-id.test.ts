import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {createRequestId} from '../lib/browser-request-id';

test('HTTPS 使用原生 UUID 并保留 Crypto 调用上下文',()=>{
 const source={marker:'native',getRandomValues:(bytes:Uint8Array)=>bytes,randomUUID(){assert.equal(this.marker,'native');return 'native-id';}};
 assert.equal(createRequestId(source),'native-id');
});
test('HTTP 缺少 randomUUID 时生成服务端可接受的 UUID v4',()=>{
 const source={getRandomValues(bytes:Uint8Array){bytes.fill(255);return bytes;}};
 assert.equal(createRequestId(source),'ffffffff-ffff-4fff-bfff-ffffffffffff');
});
test('HTTP 回退使用独立的随机编号',()=>{
 const source={getRandomValues:(bytes:Uint8Array)=>webcrypto.getRandomValues(bytes)};
 const ids=Array.from({length:1000},()=>createRequestId(source));
 assert.equal(new Set(ids).size,1000);
 for(const id of ids)assert.match(id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
