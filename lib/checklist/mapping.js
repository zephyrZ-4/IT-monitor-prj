'use strict';
const crypto = require('node:crypto');
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const text = value => String(value ?? '').trim();
function normalize(row) {
  const item = text(row['需求标识']), user = text(row['评审专家']), number = text(row['编号']);
  // 评审专家留空时仍保留该行，使错误能够归属到具体工作项并在预览列表中展示，
  // 而不是让整个 Excel 在解析阶段直接失败。
  if (!item || !number) throw Error('需求标识、编号不能为空');
  let result = text(row['评审结果']).toLowerCase();
  if (result === 'n/a') result = 'na';
  if (result && !['ok','nok','na'].includes(result)) throw Error('评审结果只支持 OK、NOK、NA 或空值');
  return { item, user, number, result, comment: text(row['检查说明']).replace(/\r\n?/g,'\n') };
}
function unwrap(value) {
  if (value == null || (typeof value === 'string' && !value.trim())) {
    return {root:{},wrap:root=>JSON.stringify(root)};
  }
  if (typeof value === 'string') return { root: JSON.parse(value), wrap: root => JSON.stringify(root) };
  if (value && typeof value.value === 'string') {
    return { root: value.value.trim()?JSON.parse(value.value):{}, wrap: root => ({...value,value:JSON.stringify(root)}) };
  }
  if (value && !Array.isArray(value) && typeof value === 'object') return { root: structuredClone(value), wrap: root => root };
  throw Error('Checklist 字段必须是 JSON 对象、JSON 字符串或富文本 value；字段为空时不会自动新建');
}
function mapChanges(value, rows, rule, context) {
  const {root,wrap} = unwrap(value);
  if (!root || Array.isArray(root) || typeof root !== 'object') throw Error('Checklist JSON 根结构错误');
  // Production callers supply reviewers from the actual configured user field.
  // Existing opinion partitions are never evidence of reviewer authorization.
  const configuredExperts=context?.assessors||[];
  if(!configuredExperts.length) throw Error('工作项未配置评审专家，请先使用“批量增加评审专家”完成配置');
  const byNumber=new Map(),uuidCounts=new Map();
  for(const row of context?.template||[]){const uuid=text(row.uuid);if(uuid)uuidCounts.set(uuid,(uuidCounts.get(uuid)||0)+1);if(row.row_type!=='group'){const number=text(row.number);byNumber.set(number,[...(byNumber.get(number)||[]),row]);}}
  const diffs=[], seen=new Map();
  for (const row of rows) {
    if(!row.user) throw Error(`Excel 第 ${row.excelRow ?? '未知'} 行未填写评审专家`);
    const key=JSON.stringify([row.user,row.number]);
    if (seen.has(key)) {
      if (hash(seen.get(key)) !== hash({result:row.result,comment:row.comment})) throw Error(`重复行冲突：${row.user} / ${row.number}`);
      continue;
    }
    seen.set(key,{result:row.result,comment:row.comment});
    const users=configuredExperts.filter(k=>k.trim()===row.user);
    if(!users.length) throw Error(`工作项未配置评审专家 ${row.user}`);
    if(users.length!==1) throw Error(`评审专家 ${row.user} 匹配不唯一`);
    if(!row.result&&!row.comment)continue;
    const user=users[0],existing=Object.hasOwn(root,user)?root[user]:undefined;
    if(existing!==undefined&&(!existing||typeof existing!=='object'||Array.isArray(existing)))throw Error(`专家 ${user} 意见结构错误`);
    const expert=existing||{__STATUS__:{attr:{state:'DRAFT'}}}, state=expert?.__STATUS__?.attr?.state??'DRAFT';
    if(!rule.expertStates.includes(state)) throw Error(`专家 ${row.user} 状态 ${state ?? '未设置'} 不允许导入`);
    const keys=Object.keys(expert).filter(k=>k!=='__STATUS__' && text(expert[k]?.column?.number)===row.number);
    if(keys.length>1) throw Error(`专家 ${row.user} 编号 ${row.number} 不存在或不唯一`);
    const matching=byNumber.get(row.number)||[];
    const created=keys.length===0;
    let entry;
    if(created){
      const templates=byNumber.get(row.number)||[];
      if(templates.length!==1||!text(templates[0].uuid))throw Error(`专家 ${row.user} 编号 ${row.number} 在当前检查单模板中不存在或不唯一，请检查检查项类型及管理员模板配置`);
      const template=templates[0],uuid=text(template.uuid);
      if(uuid==='__STATUS__'||Object.hasOwn(expert,uuid))throw Error(`检查项 UUID ${uuid} 冲突，请检查模板与已有意见`);
      if(uuidCounts.get(uuid)!==1)throw Error(`检查项 UUID ${uuid} 在模板中不唯一`);
      entry={column:Object.fromEntries(Object.entries(template).filter(([k])=>!['uuid','row_type'].includes(k))),attr:{result:rule.resultMap.na,comment:''}};
      Object.defineProperty(expert,uuid,{value:entry,enumerable:true,writable:true,configurable:true});
    }else entry=expert[keys[0]];
    if(!entry.attr || Array.isArray(entry.attr)) throw Error('检查项 attr 结构错误');
    const before=created?{result:null,comment:null}:{result:entry.attr.result,comment:entry.attr.comment};
    if(row.result) entry.attr.result=rule.resultMap[row.result];
    if(row.comment) entry.attr.comment=row.comment;
    const after={result:entry.attr.result,comment:entry.attr.comment};
    if(hash(before)!==hash(after)) {
      if(!expert.__STATUS__)expert.__STATUS__={attr:{state:'DRAFT'}};
      Object.defineProperty(root,user,{value:expert,enumerable:true,writable:true,configurable:true});
      const current=matching.length===1?matching[0]:null;
      const changed=!created && current && ['checkitem','checkpoint'].some(k=>text(entry.column[k])!==text(current[k]));
      const source=created?'新增检查项':current && keys[0]===text(current.uuid) && !changed?'当前模板':'历史检查项';
      const warning=created?undefined:!current?'当前模板无唯一对应编号，保留历史检查项':
        changed?'检查内容已变化，沿用工作项原文':source==='历史检查项'?'沿用原 UUID':undefined;
      diffs.push({user:row.user,number:row.number,before,after,...(context?.enforceTemplate?{source,warning}:{}),...(changed?{original:entry.column,current}: {})});
    }
  }
  if(rule.setDraft) for(const user of new Set(diffs.map(d=>d.user))) {
    const expert=root[Object.keys(root).find(k=>k.trim()===user)];
    const before=expert.__STATUS__.attr.state;
    expert.__STATUS__.attr.state='DRAFT';
    if(before!=='DRAFT') diffs.push({user,number:'意见状态',before,after:'DRAFT'});
  }
  return {value:wrap(root),diffs};
}
function validateRules(rules) {
  if(!Array.isArray(rules)) throw Error('规则必须是数组');
  const seen=new Set();
  for(const r of rules) {
    if(!r.project || !r.type || !Array.isArray(r.statuses) || !r.statuses.length || !Array.isArray(r.expertStates) || !r.expertStates.length) throw Error('每条规则必须填写 project、type、statuses、expertStates');
    if(r.expertStates.some(s=>!['DRAFT','SUBMITTED'].includes(s))) throw Error('专家状态只能是 DRAFT 或 SUBMITTED');
    if(typeof r.setDraft!=='boolean') throw Error('setDraft 必须为布尔值');
    if(!r.resultMap || ['ok','nok','na'].some(k=>typeof r.resultMap[k]!=='string'||!r.resultMap[k])) throw Error('resultMap 必须配置 ok/nok/na 的实际存储值');
    if(r.assessorField!==undefined&&(typeof r.assessorField!=='string'||!/^[A-Za-z][A-Za-z0-9_]*$/.test(r.assessorField)))throw Error('assessorField 必须是评审专家字段 ID');
    if(r.checklistTypeIds!==undefined&&(!Array.isArray(r.checklistTypeIds)||r.checklistTypeIds.length>1000||r.checklistTypeIds.some(id=>typeof id!=='string'||!id||id.length>200||/[\/\\\x00-\x1f]/.test(id)||['.','..'].includes(id))||new Set(r.checklistTypeIds).size!==r.checklistTypeIds.length))throw Error('全局检查单类型选择无效');
    if(r.checklistTemplates!==undefined){
      if(!r.checklistTemplates||Array.isArray(r.checklistTemplates)||typeof r.checklistTemplates!=='object')throw Error('checklistTemplates 必须为按检查项类型 ID 保存的模板对象');
      for(const template of Object.values(r.checklistTemplates)){
        if(!Array.isArray(template))throw Error('每份检查单模板必须是数组');
        const uuids=new Set();for(const row of template){if(row.row_type==='group')continue;if(!text(row.number)||!text(row.uuid)||uuids.has(row.uuid))throw Error('检查项必须有编号和不重复的原模板 UUID');uuids.add(row.uuid);}
      }
    }
    const key=JSON.stringify([r.project,r.type]); if(seen.has(key)) throw Error('同项目同类型不能重复配置'); seen.add(key);
  }
  return rules;
}
module.exports={hash,normalize,mapChanges,validateRules};
