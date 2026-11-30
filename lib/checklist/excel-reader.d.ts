export function readFirstSheet(filename:string):AsyncGenerator<{number:number;values:unknown[]}>;
export function readSheetLayout(filename:string,sheetName:string):Promise<{rows:{number:number;values:unknown[]}[];merges:string[]}>;
