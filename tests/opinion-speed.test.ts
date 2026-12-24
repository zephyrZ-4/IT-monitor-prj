import {test} from 'node:test';
import assert from 'node:assert/strict';
import {OpinionScheduler,profiles,isSpeed} from '../lib/opinion-speed';

const wait=(ms:number)=>new Promise(r=>setTimeout(r,ms));
test('all speed profiles cap simultaneous jobs and writes',async()=>{
 assert.equal(isSpeed('constructor'),false);
 for(const speed of ['slow','medium','fast'] as const){
  const gate=new OpinionScheduler();
  gate.configure(speed);
  const p=profiles[speed];
  let total=0,writing=0,peak=0,peakWrites=0;
  const jobs=[true,false,false].map(async write=>{
   let active=0;
   await gate.run(Array(7).fill(1),write,async()=>{
    total++;active++;if(write)writing++;
    peak=Math.max(peak,total);peakWrites=Math.max(peakWrites,writing);
    assert.ok(active<=(write?p.writes:p.preview));
    await wait(5);
    total--;active--;if(write)writing--;
   });
  });
  await Promise.all(jobs);
  assert.equal(peak,p.total);assert.equal(peakWrites,p.writes);
 }
});
test('live switches affect queued items only and never restart a write',async()=>{
 const gate=new OpinionScheduler();
 gate.configure('slow');
 const started:number[]=[];
 let release!:()=>void;
 const block=new Promise<void>(r=>{release=r;});
 let active=0;
 const done=gate.run([1,2,3,4],true,async i=>{
  started.push(i);active++;
  if(i<=2)await block;
  else assert.equal(active,1);
  active--;
 });
 assert.deepEqual(started,[1]);
 gate.configure('fast');
 assert.deepEqual(started,[1,2]);
 gate.configure('slow');
 assert.equal(active,2);
 release();await done;
 assert.deepEqual(started,[1,2,3,4]);
});
test('pressure overrides fast mode and recovers in stages',()=>{
 const gate=new OpinionScheduler();gate.configure('fast');
 for(let i=0;i<3;i++)gate.observe(2100);
 assert.equal(gate.effective,'medium');
 gate.observe(5100);assert.equal(gate.effective,'slow');
 for(let i=0;i<12;i++)gate.observe(100);
 assert.equal(gate.effective,'medium');
 for(let i=0;i<12;i++)gate.observe(100);
 assert.equal(gate.effective,'fast');
 gate.observe(30,Error('Polarion HTTP 429'));
 assert.equal(gate.effective,'slow');
});
test('cancel stops scheduling and errors drain running work',async()=>{
 const gate=new OpinionScheduler();
 gate.configure('slow');
 let calls=0;
 await gate.run([1,2],true,async()=>{calls++;return false as const;});
 assert.equal(calls,1);
 gate.configure('medium');
 let complete=false;
 await assert.rejects(gate.run([1,2],false,async n=>{
  if(n===1)throw Error('stop');
  await wait(10);complete=true;
 }),/stop/);
 assert.ok(complete);
});
