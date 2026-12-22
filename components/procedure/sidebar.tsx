import { DocumentIcon, ReportIcon } from "./icons";

export type ConverterKey = "procedure" | "procedure_v1" | "procedure_split_thought" | "report" | "report_v1";

export function Sidebar({ active, onChange }: { active: ConverterKey; onChange: (key: ConverterKey) => void }) {
  return (
    <nav className="converter-tabs" aria-label="转换类型">
        <button className={`nav-item${active === "procedure" ? " nav-item-active" : ""}`} type="button" aria-current={active === "procedure" ? "page" : undefined} onClick={() => onChange("procedure")}>
          <DocumentIcon />
          <span>规程转换</span>
        </button>
        <button className={`nav-item${active === "procedure_v1" ? " nav-item-active" : ""}`} type="button" aria-current={active === "procedure_v1" ? "page" : undefined} onClick={() => onChange("procedure_v1")}>
          <DocumentIcon />
          <span>规程转换_V1</span>
        </button>
        <button className={`nav-item${active === "procedure_split_thought" ? " nav-item-active" : ""}`} type="button" aria-current={active === "procedure_split_thought" ? "page" : undefined} onClick={() => onChange("procedure_split_thought")}>
          <DocumentIcon />
          <span>验证规程_剥离验证思路</span>
        </button>
        <button className={`nav-item${active === "report" ? " nav-item-active" : ""}`} type="button" aria-current={active === "report" ? "page" : undefined} onClick={() => onChange("report")}>
          <ReportIcon />
          <span>报告转换</span>
        </button>
        <button className={`nav-item${active === "report_v1" ? " nav-item-active" : ""}`} type="button" aria-current={active === "report_v1" ? "page" : undefined} onClick={() => onChange("report_v1")}>
          <ReportIcon />
          <span>验证报告_V1</span>
        </button>
      </nav>


  );
}
