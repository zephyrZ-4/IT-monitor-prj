'use strict';
class Polarion {
  constructor(base,token,field='itemId') {this.base=base.replace(/\/$/,'').replace(/\/polarion$/,'')+'/polarion/rest/v1';this.token=token;this.field=field;}
  async request(path,options={}) {
    const response=await fetch(this.base+path,{...options,signal:AbortSignal.timeout(60000),headers:{Authorization:`Bearer ${this.token}`,Accept:'application/json','Content-Type':'application/json',...options.headers}});
    const body=await response.text();
    if(!response.ok) {
      let detail='';
      try {const parsed=body?JSON.parse(body):null;detail=parsed?.errors?.map(e=>e.detail||e.title||e.status).filter(Boolean).join('；')||parsed?.message||'';} catch {detail=body.slice(0,800);}
      throw Error(`Polarion HTTP ${response.status}${detail?'：'+detail:'；请检查权限、字段配置或服务日志'}`);
    }
    return {body:body?JSON.parse(body):null,etag:response.headers.get('etag')};
  }
  path(project,id='') {return `/projects/${encodeURIComponent(project)}/workitems${id?'/'+encodeURIComponent(id):''}`;}
  async list(path) {
    const result=[];const seen=new Set();
    while(path){if(seen.has(path)||seen.size>=10000)throw Error('Polarion 分页异常');seen.add(path);
      const {body}=await this.request(path);result.push(...(body?.data||[]));
      const next=body?.links?.next;if(!next)break;
      // Polarion base.url can use an internal hostname. Never send credentials there:
      // retain only the REST path and always request the configured server.
      const url=new URL(typeof next==='string'?next:next.href,this.base+path);
      const prefix='/polarion/rest/v1';if(!url.pathname.startsWith(prefix+'/'))throw Error('分页地址无效');
      path=url.pathname.slice(prefix.length)+url.search;
    }return result;
  }
  async projects(){return (await this.list('/projects?'+new URLSearchParams({'fields[projects]':'name','page[size]':'100'}))).map(p=>({id:p.id,title:p.attributes?.name||p.id}));}
  documentPath(project,document){const parts=document.split('/');if(parts.length!==2||parts.some(x=>!x||x==='.'||x==='..'))throw Error('请选择有效文档');return `/projects/${encodeURIComponent(project)}/spaces/${encodeURIComponent(parts[0])}/documents/${encodeURIComponent(parts[1])}`;}
  async documents(project){
    try{return {source:'documents',documents:(await this.list(`/projects/${encodeURIComponent(project)}/documents?`+new URLSearchParams({'fields[documents]':'title,moduleFolder','page[size]':'100'}))).map(d=>({id:d.id.slice(project.length+1),title:d.attributes?.title||d.id}))};}
    catch(e){if(!/HTTP (404|405)/.test(e.message))throw e;}
    // Older Polarion versions lack the document listing endpoint. Discover nonempty
    // Documents from native Work Item module relationships, then load their titles.
    const items=await this.list(this.path(project)+'?'+new URLSearchParams({'fields[workitems]':'module','page[size]':'100'}));
    const ids=[...new Set(items.map(i=>i.relationships?.module?.data?.id).filter(id=>id?.startsWith(project+'/')).map(id=>id.slice(project.length+1)))];
    const documents=[];for(const id of ids){const {body}=await this.request(this.documentPath(project,id));documents.push({id,title:body.data.attributes?.title||id});}
    return {source:'workitem-modules',documents};
  }
  async documentItems(project,document){
    const {body}=await this.request(this.documentPath(project,document));
    const name=document.split('/')[1].replace(/([+\-!(){}\[\]^"~*?:\\/|&])/g,'\\$1');
    const items=await this.list(this.path(project)+'?'+new URLSearchParams({query:`module.id:"${name}"`,'fields[workitems]':`id,title,type,status,module,${this.field}`,'page[size]':'100'}));
    return {title:body.data.attributes?.title||document,items:items.filter(i=>i.relationships?.module?.data?.id===project+'/'+document)};
  }
  async find(project,item) {
    const escaped=item.replace(/([+\-!(){}\[\]^"~*?:\\/|&])/g,'\\$1');
    const query=new URLSearchParams({query:`${this.field}:"${escaped}"`,'fields[workitems]':`id,title,type,status,${this.field}`,'page[size]':'100'});
    let path=this.path(project)+'?'+query, matches=[];
    for(let page=0;page<100;page++) {
      const {body}=await this.request(path);
      matches.push(...(body?.data||[]).filter(x=>String(x.attributes?.[this.field]??'').trim()===item));
      const next=body?.links?.next;
      if(!next) return matches;
      const url=new URL(typeof next==='string'?next:next.href,this.base+path);
      if(!url.href.startsWith(this.base+'/')) throw Error('拒绝跟随跨服务分页地址');
      path=url.href.slice(this.base.length);
    }
    throw Error('匹配结果过多，请缩小项目范围');
  }
  async get(project,id,reviewerFields=[]) {const fields=['id','title','type','status','module',this.field,'checklistResultData','checklistType','submitRevision','updated',...reviewerFields];const result=await this.request(this.path(project,id)+'?'+new URLSearchParams({'fields[workitems]':[...new Set(fields)].join(',')}));return {data:result.body.data,etag:result.etag};}
  async patch(project,id,value,etag) {return this.request(this.path(project,id),{method:'PATCH',headers:etag?{'If-Match':etag}:{},body:JSON.stringify({data:{type:'workitems',id:`${project}/${id}`,attributes:{checklistResultData:value}}})});}
}
module.exports={Polarion};
