export class ReadBudget {constructor(ms?:number);remaining():number}
export function cacheKey(base:string,token:string,field:string,kind:string,scope:unknown):string;
export function cachedRead<T>(key:string,ttl:number,work:()=>Promise<T>,refresh?:boolean):Promise<T>;
export function parallelMap<T,R>(values:T[],limit:number,work:(value:T,index:number)=>Promise<R>):Promise<R[]>;
