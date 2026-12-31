import Link from "next/link";
import { href, routes, type Query, type Sheet, type View } from "@/lib/svn/views";
import { ExpandableRow } from "./controls";

export function Filters({ view, query, options, placeholder }: {
  view: View; query: Query; options: string[]; placeholder: string;
}) {
  const persistent = Object.entries(query).filter(([k]) => !["page","filter","q"].includes(k));
  return <form className="toolbar" action={routes[view]} key={JSON.stringify(query)}>
    {persistent.map(([key,value]) => <input key={key} type="hidden" name={key} value={value}/>)}
    <input className="input" name="q" placeholder={placeholder} aria-label={placeholder} defaultValue={query.q}/>
    {!!options.length && <select className="select" name="filter" defaultValue={query.filter} aria-label="筛选条件">
      <option value="">全部{view === "overview" ? "状态" : ""}</option>
      {options.map(label => <option key={label}>{label}</option>)}
    </select>}
    <button className="btn primary">查询</button>
    {(query.q || query.filter) && <Link className="btn" href={href(view,Object.fromEntries(persistent))}>重置</Link>}
  </form>;
}

function cell(header: string, value: string | number, server = "") {
  const text = String(value);
  if (header === "仓库名称" || header === "用户名") {
    const view = header === "仓库名称" ? "repo" : "user";
    return <Link className="link" prefetch={false} href={href(view, { [view]: text, server })}>{text}</Link>;
  }
  const color = text === "正常" || text.endsWith("读写") ? "svn-green" : text.endsWith("只读") ? "svn-blue"
    : text === "未配置" || text === "无权限" || header === "采集状态" ? "svn-warn" : "";
  return <span className={color}>{text}</span>;
}

export function Grid({ view, sheet, query, fixed = false }: {
  view: View; sheet: Sheet; query: Query; fixed?: boolean;
}) {
  const { headers, rows, detailHeaders } = sheet;
  const size = 20, pages = Math.max(1, Math.ceil(rows.length / size));
  const page = fixed ? 1 : Math.max(1, Math.min(pages, Math.floor(Number(query.page) || 1)));
  const visible = fixed ? rows : rows.slice((page - 1) * size, page * size);
  const url = (next: Query) => href(view, { ...query, page: "", ...next });
  if (!rows.length) return <div className="empty">{fixed ? "本路径未单独配置规则" : "暂无匹配记录"}</div>;
  return <>
    <div className="table-wrap"><table><thead><tr>
      {headers.map(title => <th key={title}>{fixed ? title :
        <Link prefetch={false} href={url({ sort: title, order: query.sort === title && query.order !== "desc" ? "desc" : "asc" })}>
          {title} <small>{query.sort === title ? query.order === "desc" ? "↓" : "↑" : "⇅"}</small>
        </Link>}</th>)}
      {detailHeaders && <th>目录权限</th>}
    </tr></thead><tbody>
      {visible.map(({cells, details, server}) => {
        const key = JSON.stringify([query.server,query.repo,query.user,server,cells[0]]);
        const values = cells.map((value,i) => <td key={headers[i]}>{cell(headers[i], value, server ?? (view === "user" ? query.server : ""))}</td>);
        if (!details || !detailHeaders) return <tr key={key}>{values}</tr>;
        return <ExpandableRow key={key} cells={values} columns={headers.length} details={
          <table><thead><tr>{detailHeaders.map(header => <th key={header}>{header}</th>)}</tr></thead>
            <tbody>{details.map(line => <tr key={line[0]}>{line.map((value,i) =>
              <td key={i}>{cell(detailHeaders[i], value)}</td>)}</tr>)}</tbody></table>
        }/>;
      })}
    </tbody></table></div>
    {!fixed && <div className="svn-pages">共 {rows.length} 条记录
      {pages > 1 && <>
        {page > 1 && <Link className="btn" href={url({page: String(page - 1)})}>上一页</Link>}
        <span>{page} / {pages}</span>
        {page < pages && <Link className="btn" href={url({page: String(page + 1)})}>下一页</Link>}
      </>}
    </div>}
  </>;
}
