export class Polarion {
 constructor(base:string,token:string,field?:string);
 field:string;
 request(path:string,options?:{method?:string;headers?:Record<string,string>;body?:string}):Promise<{body:any;etag:string|null}>;
 path(project:string,id?:string):string;
 projects():Promise<{id:string;title:string}[]>;
 documents(project:string,options?:{search?:string;offset?:number;limit?:number;refresh?:boolean}):Promise<{source:string;documents:{id:string;title:string}[];total:number;offset:number;hasMore:boolean}>;
 documentInfo(project:string,document:string):Promise<{title:string}>;
 documentSummary(project:string,document:string,options?:{refresh?:boolean}):Promise<{title:string;total:number;types:{id:string;count:number}[]}>;
 documentItems(project:string,document:string,identifiers?:string[]):Promise<{title:string;items:WorkItem[]}>;
 find(project:string,item:string):Promise<WorkItem[]>;
 get(project:string,id:string,reviewerFields?:string[]):Promise<{data:WorkItem;etag:string|null}>;
 patch(project:string,id:string,value:unknown,etag?:string|null):Promise<unknown>;
}
export interface WorkItem {id:string;attributes:Record<string,any>;relationships?:Record<string,{data?:any}>}
