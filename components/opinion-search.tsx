"use client";
import {useState} from 'react';

export function OpinionSearch({label,choices,value,onChange,disabled,loading=false}:{
 label:string;choices:{id:string;title:string}[];value:string;
 onChange:(id:string)=>void;disabled:boolean;loading?:boolean;
}){
 const [query,setQuery]=useState('');
 const term=query.trim().toLowerCase();
 const matches=choices.filter(t=>[t.id,t.title].some(s=>s.toLowerCase().includes(term)));
 return <>
  <input type="search" className="input" aria-label={'搜索'+label} placeholder="搜索名称或 ID"
   disabled={disabled||loading} value={query} onChange={e=>{
    setQuery(e.target.value);
    if(value)onChange('');
   }}/>
  <select className="select" aria-label={label} value={value} required disabled={disabled||loading}
   onChange={e=>onChange(e.target.value)}>
   <option value="">{loading?'正在读取…':matches.length?'请选择'+label:'没有匹配结果'}</option>
   {matches.map(t=><option key={t.id} value={t.id}>{t.title}（{t.id}）</option>)}
  </select>
 </>;
}
