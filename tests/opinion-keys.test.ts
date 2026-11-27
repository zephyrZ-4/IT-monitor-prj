import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKey,normalizeKey,validateUses} from '../lib/opinion-keys';
import {validateTicket} from '../lib/tickets';
test('意见密钥为八位字母数字混合、不区分大小写',()=>{
 const seen=new Set<string>();for(let i=0;i<200;i++){const code=generateKey();assert.match(code,/^[A-Z0-9]{8}$/);assert.match(code,/[A-Z]/);assert.match(code,/[0-9]/);assert.equal(normalizeKey(code.toLowerCase()),code);seen.add(code);}assert.equal(seen.size,200);
 assert.throws(()=>normalizeKey('not-key'));assert.throws(()=>normalizeKey(null));
});
test('使用次数验证和意见填写工单类型',()=>{
 assert.equal(validateUses(1),1);assert.throws(()=>validateUses(0));assert.throws(()=>validateUses(1.5));assert.throws(()=>validateUses('3'));
 const input=validateTicket({type:'opinion-access',applicantName:'测试',employeeId:'001'});assert.equal(input.type,'opinion-access');assert.deepEqual(input.items,[]);
 assert.throws(()=>validateTicket({type:'opinion-access',applicantName:'测试',employeeId:'001',items:[{account:'unexpected'}]}));
});
