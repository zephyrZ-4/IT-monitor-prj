import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeConnection} from '../lib/connection-settings';
import {encryptPat,decryptPat} from '../lib/polarion-secret';
test('连接地址规范化并保留代理路径，标识字段大小写不变',()=>{
 for(const url of ['http://server:8080','http://server:8080/polarion/','http://server:8080/polarion/rest/v1'])assert.equal(normalizeConnection({url,itemIdField:'itemId'}).url,'http://server:8080/polarion');
 assert.equal(normalizeConnection({url:'https://server/proxy/polarion',itemIdField:'ItemId'}).itemIdField,'ItemId');
 assert.equal(normalizeConnection({url:'https://server/proxy/polarion',itemIdField:'itemId'}).url,'https://server/proxy/polarion');
});
test('拒绝地址内凭据、非 HTTP 协议、查询参数和字段注入',()=>{
 for(const url of ['file:///x','http://user:secret@server','http://server?q=x','http://server#x'])assert.throws(()=>normalizeConnection({url,itemIdField:'itemId'}),/URL/);
 assert.throws(()=>normalizeConnection({url:'http://server',itemIdField:'itemId,status'}),/字段/);
 assert.throws(()=>normalizeConnection({url:'http://server',itemIdField:'itemId',pat:'new token'}),/PAT/);
 assert.throws(()=>normalizeConnection({url:'http://server',itemIdField:'itemId',pat:'new',clearPat:true}),/同时/);
});
test('PAT 加密使用随机 nonce，密文不可原文读取且不能被篡改',()=>{
 const previous=process.env.POLARION_SETTINGS_KEY;process.env.POLARION_SETTINGS_KEY='1'.repeat(64);
 try{const a=encryptPat('test-pat-secret'),b=encryptPat('test-pat-secret');assert.notEqual(a,b);assert(!a.includes('test-pat-secret'));assert.equal(decryptPat(a),'test-pat-secret');assert.throws(()=>decryptPat(a.slice(0,-2)+'xx'),/无法读取/);assert.equal(encryptPat(''),'');}
 finally{if(previous===undefined)delete process.env.POLARION_SETTINGS_KEY;else process.env.POLARION_SETTINGS_KEY=previous;}
});
