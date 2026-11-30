'use strict';
const unzipper=require('unzipper');
const {SaxesParser}=require('saxes');
const path=require('node:path').posix;
const {PassThrough}=require('node:stream');
const MAIN='http://schemas.openxmlformats.org/spreadsheetml/2006/main';

function parser(){
  const p=new SaxesParser({xmlns:true});
  p.on('doctype',()=>{throw Error('Excel XML 不允许包含 DTD');});
  return p;
}
async function parseEntry(entry,p){
  const stream=xmlStream(entry);
  for await(const chunk of stream)p.write(chunk);
  p.close();
}
function xmlStream(entry){
  const input=entry.stream(),output=new PassThrough();
  input.on('error',error=>output.destroy(error));input.pipe(output);output.setEncoding('utf8');
  return output;
}
function attr(tag,name){return Object.values(tag.attributes).find(a=>a.local===name)?.value;}

// Some OOXML writers use an explicit namespace prefix (x:row, x:c).
// ExcelJS silently emits zero rows for these valid worksheet elements.
// Resolve namespaces rather than raw tag names; stream rows without loading
// the full worksheet into memory. Both prefixed and default namespaces work.
async function* namespaceRows(filename,sheetName,layout){
  const zip=await unzipper.Open.file(filename);
  const entries=new Map(zip.files.map(e=>[e.path,e]));
  const wb=entries.get('xl/workbook.xml'),rels=entries.get('xl/_rels/workbook.xml.rels');
  if(!wb||!rels)throw Error('Excel 缺少工作簿或关系文件');
  let sheetId,target,stringsTarget;
  const w=parser();w.on('opentag',tag=>{if(tag.uri===MAIN&&tag.local==='sheet'&&!sheetId&&(!sheetName||attr(tag,'name')===sheetName))sheetId=attr(tag,'id');});
  await parseEntry(wb,w);
  const r=parser();r.on('opentag',tag=>{
    if(tag.local!=='Relationship'||attr(tag,'TargetMode')==='External')return;
    if(attr(tag,'Id')===sheetId)target=attr(tag,'Target');
    if((attr(tag,'Type')||'').endsWith('/sharedStrings'))stringsTarget=attr(tag,'Target');
  });await parseEntry(rels,r);
  const resolve=t=>t.startsWith('/')?t.slice(1):path.normalize(path.join('xl',t));
  const sheet=target&&entries.get(resolve(target));
  if(!sheet)throw Error(sheetName?`Excel 缺少工作表：${sheetName}`:'Excel 第一张工作表文件不存在');
  const strings=[];
  const shared=stringsTarget?entries.get(resolve(stringsTarget)):entries.get('xl/sharedStrings.xml');
  if(shared){
    let value='',inText=false,phonetic=0;
    const s=parser();
    s.on('opentag',tag=>{if(tag.uri!==MAIN)return;if(tag.local==='si')value='';if(tag.local==='rPh')phonetic++;if(tag.local==='t'&&!phonetic)inText=true;});
    s.on('text',text=>{if(inText)value+=text;});
    s.on('closetag',tag=>{if(tag.uri!==MAIN)return;if(tag.local==='t')inText=false;if(tag.local==='rPh')phonetic--;if(tag.local==='si')strings.push(value);});
    await parseEntry(shared,s);
  }
  let row,cell,capture=false,rows=[];
  const p=parser();
  p.on('opentag',tag=>{
    if(tag.uri!==MAIN)return;
    if(tag.local==='mergeCell'&&layout)layout.merges.push(attr(tag,'ref'));
    if(tag.local==='row')row={number:Number(attr(tag,'r')),values:[]};
    if(tag.local==='c'&&row){
      const ref=attr(tag,'r')||'',letters=/^[A-Z]+/i.exec(ref)?.[0];
      let column=0;if(letters)for(const c of letters.toUpperCase())column=column*26+c.charCodeAt(0)-64;
      cell={column:column||row.values.length||1,type:attr(tag,'t'),value:''};
    }
    if(cell&&(tag.local==='v'||(tag.local==='t'&&cell.type==='inlineStr')))capture=true;
  });
  p.on('text',text=>{if(capture&&cell)cell.value+=text;});
  p.on('closetag',tag=>{
    if(tag.uri!==MAIN)return;
    if(tag.local==='v'||tag.local==='t')capture=false;
    if(tag.local==='c'&&cell){
      let value=cell.value;
      if(cell.type==='s'){
        if(!/^\d+$/.test(value)||strings[Number(value)]===undefined)throw Error('Excel 共享文本索引无效');
        value=strings[Number(value)];
      }
      if(cell.type==='e')throw Error(`Excel 第 ${row.number} 行包含错误单元格 ${value}`);
      // Keep identifiers and reviewer IDs as text, including leading zeros.
      row.values[cell.column]=value;cell=null;
    }
    if(tag.local==='row'&&row){rows.push(row);row=null;}
  });
  const stream=xmlStream(sheet);
  for await(const chunk of stream){p.write(chunk);for(const value of rows)yield value;rows=[];}
  p.close();for(const value of rows)yield value;
}

async function* readFirstSheet(filename){
  yield* namespaceRows(filename);
}
async function readSheetLayout(filename,sheetName){
  const layout={rows:[],merges:[]};let count=0;
  for await(const row of namespaceRows(filename,sheetName,layout)){
    if(++count>50000)throw Error(`工作表 ${sheetName} 超过 50000 行`);
    if(row.values.length>500)throw Error(`工作表 ${sheetName} 超过 500 列`);
    layout.rows.push(row);
  }return layout;
}
module.exports={readFirstSheet,readSheetLayout};
