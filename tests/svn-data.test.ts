import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { parseCollection, resolveInventory } from "../lib/svn/permissions";
import { overdue } from "../lib/svn/status";
import { buildView, countLevels, issues } from "../lib/svn/views";
import { exportSvn } from "../lib/svn/export";

const example = {
  name:"A", users:["one","two","three"], auth:"write", anon:"read", restricted:true,
  aliases:[["second","two"]], groups:[["dev",["one","&second"]],["team",["@dev"]],["empty",[]]],
  paths:[
    ["/",[["*","r"]]], ["/src",[["@team","wr"],["two","r"],["*",""]]],
    ["/src/private",[["one",""]]], ["/run",[["*","wr"]]], ["other:/",[["*",""]]],
  ],
};
const inventory = resolveInventory("A",example);
const repo = {name:"A",manager:"甲",employeeId:"0001",error:"",collected:null,inventory};

test("SVN · 目录继承、显式拒绝、组嵌套、别名、wr 和匿名上限", () => {
  const [one,two,three] = inventory.accounts;
  assert.deepEqual(inventory.paths.map(p=>p.path),["/","/run","/src","/src/private"]);
  assert.deepEqual(one.access.map(a=>a.right),["r","rw","rw",""]);
  assert.deepEqual(two.groups,["dev","team"]);
  assert.deepEqual(two.access[3],{right:"rw",source:"@team",origin:"/src"});
  assert.equal(three.access[2].right,"");
  assert.equal(inventory.paths[1].anonymous.right,"r");
  assert.deepEqual(countLevels(inventory.accounts),[3,0,0]);
  assert.deepEqual(issues(repo),[0,1,0,0]);
});
test("SVN · 库专属规则、匿名、全库上限与无 authz 的不同语义",()=>{
  const data = resolveInventory("A",{...example,auth:"read", paths:[
    ["A:/",[["$authenticated","rw"],["$anonymous",""]]],["/",[["*",""]]],["/tmp",[["~@dev","rw"]]],
  ]});
  assert.equal(data.accounts[0].level,"全库只读");
  assert.equal(data.paths[0].anonymous.right,"");
  assert.equal(data.paths[1].anonymous.right,"r");
  assert.equal(resolveInventory("A",{...example,paths:[]}).accounts[0].level,"无权限");
  assert.equal(resolveInventory("A",{...example,paths:[],restricted:false}).accounts[0].level,"全库读写");
});
test("SVN · 异常仓库不能计作无权限，未知字段不入库",()=>{
  const entries = parseCollection({version:1,repositories:[{...example,unexpected:"SENSITIVE"},
    {...example,name:"B",groups:[["bad",["@bad"]]]}, {...example,name:"C",paths:[["/",[["*","x"]]]]}]});
  assert.equal(entries[1].inventory,null);
  assert.ok(entries[2].error);
  assert.ok(!JSON.stringify(entries).includes("SENSITIVE"));
  assert.throws(()=>parseCollection({version:1,repositories:[]}));
  assert.throws(()=>parseCollection({version:1,repositories:[example,example]}));
});
test("SVN · 成功后恰好 24 小时不提示，超过 24 小时才提示",()=>{
  const t = Date.UTC(2026,11,28);
  assert.equal(overdue(null,t),false);
  assert.equal(overdue(new Date(t).toISOString(), t + 86400000),false);
  assert.equal(overdue(new Date(t).toISOString(), t + 86400001),true);
});
test("SVN · 同名跨库、按工号和权限筛选、Excel 包含路径来源", async ()=>{
  const repos = [repo,{...repo,name:"B",employeeId:"0002",inventory:resolveInventory("B",{...example,auth:"read"})}];
  assert.equal(buildView(repos,"overview",{q:"0002"}).sheets[0].rows.length,1);
  const {users,sheets} = buildView(repos,"user",{user:"two",filter:"部分读写"});
  assert.equal(users.size,3);
  assert.equal(users.get("one")?.length,2);
  assert.equal(sheets[0].rows.length,1);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await exportSvn(repos,"user",{user:"two",q:"A"},"测试")).buffer);
  assert.equal(wb.worksheets[0].rowCount,2);
  assert.equal(wb.getWorksheet("目录权限")!.getCell("D5").value,"继承自 /src · @team");
});
