export interface OpinionRule { project:string; type:string; statuses:string[]; expertStates:string[]; setDraft:boolean; resultMap:Record<string,string>; assessorField?:string; checklistTypeIds?:string[]; checklistTemplates?:Record<string,Record<string,string>[]> }
export interface InputRow {item:string; user:string; number:string; result:string; comment:string; excelRow?:number}
export function hash(value:unknown):string;
export function normalize(row:Record<string,unknown>):InputRow;
export function validateRules(value:unknown):OpinionRule[];
export function mapChanges(value:unknown,rows:InputRow[],rule:OpinionRule,context:{assessors:string[];template:Record<string,string>[];enforceTemplate?:boolean}):{value:unknown;diffs:unknown[]};
