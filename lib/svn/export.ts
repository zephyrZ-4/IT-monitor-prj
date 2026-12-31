import ExcelJS from "exceljs";
import { formatDate } from "@/lib/format";
import { buildView, collected, owner, pathIndex, repoUrl, repoStatus, titles, type Query, type View } from "./views";
import type { Repo } from "./store";
import { rights } from "./permissions";

export async function exportSvn(all: Repo[], view: View, query: Query, author: string) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = author;
  const { sheets, repo, repos } = buildView(all, view, query);
  const info = [["页面", titles[view]], ["导出时间", formatDate(new Date())], ["关键词", query.q ?? ""], ["筛选", query.filter ?? "全部"]];
  if (query.server || view === "repo") info.push(["服务器",repo?.server.label ?? "未匹配"]);
  if (view === "repo" && repo) {
    info.push(["仓库", repo.name], ["仓库地址",repoUrl(repo)], ["负责人", owner(repo)], ["最近成功", collected(repo)], ["采集状态", repoStatus(repo)]);
    if (query.tab === "paths" && repo.inventory) {
      const path = repo.inventory.paths[pathIndex(repo.inventory, query)];
      info.push(["目录", path.path], ["匿名权限", rights[path.anonymous.right]]);
    }
  }
  if (view === "user" && query.user) info.push(["用户名", query.user]);
  for (const r of repos.filter(r => r.error)) info.push(["采集异常 · " + r.server.label + " / " + r.name, r.error + "，最近成功 " + collected(r)]);
  function addSheet(name: string, headers: string[]) {
    const page = workbook.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
    page.columns = headers.map(header => ({ header, width: /成员（|路径|来源|说明/.test(header) ? 48 : 24 }));
    const top = page.getRow(1);
    top.font = { bold: true, color: { argb: "FFFFFFFF" } };
    top.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF263445" } };
    page.autoFilter = { from: "A1", to: { row: 1, column: headers.length } };
    return page;
  }
  for (const sheet of sheets) {
    const page = addSheet(sheet.title, sheet.headers);
    const paths = sheet.detailHeaders && addSheet("目录权限", [sheet.headers[0], ...sheet.detailHeaders, "服务器"]);
    for (const row of sheet.rows) {
      page.addRow(row.cells);
      for (const path of row.details ?? []) paths?.addRow([row.cells[0], ...path, view === "repo" ? repo?.server.label : row.cells[1]]);
    }
  }
  addSheet("导出说明", ["项目","说明"]).addRows(info);
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}
