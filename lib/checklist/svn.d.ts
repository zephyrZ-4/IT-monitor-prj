export function svnAddress(polarionUrl:string,custom?:string):string;
export function templateId(id:string):string;
export function parseTemplate(text:string):Record<string,string>[];
export class SvnReader {
 constructor(url:string,username:string,password:string);
 test():Promise<{ok:boolean;message:string}>;
 template(id:string):Promise<Record<string,string>[]>;
}
