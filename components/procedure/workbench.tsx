"use client";

import { ChangeEvent, DragEvent, useEffect, useRef, useState } from "react";
import { CheckIcon, CloseIcon, DownloadIcon, DocumentIcon, UploadIcon } from "./icons";
import { PreviewTable } from "./preview-table";
import { GenericPreviewTable } from "./generic-preview-table";
import { Sidebar, type ConverterKey } from "./sidebar";
import type { ConversionResult } from "@/features/converters/procedure/types";

async function readConversion(response: Response, update: (text:string)=>void): Promise<ConversionResult> {
  if (!response.headers.get("content-type")?.includes("ndjson") || !response.body) {
    if (response.status === 413) return {status:"error",message:"请求过大，请核对网关和平台的上传上限。"};
    return response.json();
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) throw new Error("转换连接中断");
    const lines = (buffer + chunk.value).split("\n");
    buffer = lines.pop()!;
    for (const line of lines) {
      const event = JSON.parse(line);
      if (event.result) return event.result;
      if (event.total != null) {
        update('图片进度 ' + event.done + '/' + event.total + '，新上传 ' + (event.done-event.reused) +
          '，复用 ' + event.reused + (event.wait ? '，图床限速，自动继续还需约 ' + event.wait + ' 秒' : ''));
      }
    }
  }
}

const LEGACY_RULES = [
  "第四级标题作为一个验证功能；其下应依次包含验证规程ID、覆盖需求、验证用例、验证目标、验证说明、验证步骤和合格判据。",
  "多个需求、用例标识、验证用例或配置文件写入同一单元格并分行显示；目标和说明保留原文换行。",
  "验证步骤按编号拆分为 Excel 行：a、b、c 等为一级步骤，1)、2) 等子步骤转换为 a-1、a-2。",
  "合格判据按“步骤x中”及其子项匹配对应步骤；写入 Excel 时自动去掉开头的“步骤x中”，只保留判据正文。",
  "引用多个步骤的判据需由用户确认后复制；“上述判据均正确”等无明确步骤归属的总结文字不写入 Excel。",
  "目录、编号或步骤关系无法可靠识别时停止转换，并提示具体问题位置。",
  "图片解析为可选功能；开启后只处理验证步骤和合格判据中的图片，保留 Word 中可见的图片标题并记录位置。",
];

const CONVERTERS: Record<ConverterKey, {
  eyebrow: string;
  title: string;
  description: string;
  uploadTitle: string;
  endpoint: string;
  supportsDocm: boolean;
  imageDescription: string;
  rules: string[];
  template?: { href: string; name: string };
}> = {
  procedure: {
    eyebrow: "规程转换",
    title: "Word 转 Excel",
    description: "上传一份旧版验证规程，系统将按目录结构提取内容，并生成可直接使用的 Excel。",
    uploadTitle: "选择规程文档",
    endpoint: "/api/converters/procedure",
    supportsDocm: false,
    imageDescription: "开启后将验证步骤和合格判据中的图片上传到内网图床，并把位置写入 Excel。",
    rules: LEGACY_RULES,
  },
  procedure_v1: {
    eyebrow: "规程转换_V1",
    title: "表格规程转 Excel",
    description: "上传表格格式的验证规程，系统将逐项对齐验证步骤和期望结果。",
    uploadTitle: "选择 V1 规程文档",
    template: { href: "/templates/procedure-v1.docx?v=067", name: "规程V1_简洁表格输入模板.docx" },
    endpoint: "/api/converters/procedure-v1",
    supportsDocm: true,
    imageDescription: "开启后将验证步骤和期望结果中的图片上传到内网图床，并把位置写入 Excel。",
    rules: [
      "每个验证功能使用一张双列表格，左列为字段名，右列填写内容；保留字段名，不合并左右两列。",
      "必须包含：验证规程ID、覆盖需求ID、验证目的、验证方法、验证环境、验证输入、验证步骤、期望结果、编写人员。除期望结果可为空外，其余字段须填写。",
      "验证步骤可以用【验证思路】：或 [COM]验证思路：开头。说明及其二至四级子项（a)、i)、A)）放在首个步骤单元格顶部，独立于正式步骤编号。",
      "可在双列表格增加字段（例如 [COM]），右侧内容按纯文本保留换行，并追加为 Excel 列。",
      "验证输入的所有内容放在同一个单元格，按类型栈保留子步骤层级和换行，不拆分为 Excel 行。",
      "验证输入、验证步骤和期望结果统一为：一级 1)、二级 a)、三级 i)、四级 A)、五级 (a)。父步骤及其全部子标题、子步骤合并在同一单元格。",
      "支持 Word 自动编号、手工编号、全角符号、列表重启及混合格式。非标准编号会提示具体位置并继续转换，不会丢弃内容。",
      "期望结果优先按一级编号匹配；隐藏编号不可靠时按文档顺序对应。步骤或结果缺失时保留全部内容，缺失单元格留空并提示。",
      "建议下载模板并仅替换正文；用 Word 列表级别设置子项。标题或说明不要混入字段名。",
      "支持 DOCX 和 DOCM；DOCM 中的宏不会被执行。",
      "开启图片解析后，图片归属到所在步骤或期望结果。",
    ],
  },
  procedure_split_thought: {
    eyebrow: "验证规程_剥离验证思路",
    title: "验证思路单列导出",
    description: "上传表格格式的验证规程，将验证思路提取到 Excel 定制字段 [COM]验证思路。",
    uploadTitle: "选择规程文档",
    template: { href: "/templates/procedure-split-thought.docx?v=067", name: "验证规程_剥离验证思路_输入模板.docx" },
    endpoint: "/api/converters/procedure-split-thought",
    supportsDocm: true,
    imageDescription: "开启后将验证思路、验证步骤和期望结果中的图片上传到内网图床，并把位置写入 Excel。",
    rules: [
      "输入沿用规程 V1 的双列表格。把【验证思路】：或 [COM]验证思路：放在验证步骤开头，正式步骤另起一段。",
      "每个规程的思路写入一个 [COM]验证思路 单元格。思路中的 a)、i)、A) 依次提升为 1)、a)、i) 层级。",
      "没有思路时，该定制字段留空。正式步骤按原编号和期望结果对应。",
      "剥离版 Word 在独立字段中保留思路正文、原编号和格式，并去掉正文开头重复的字段标记。",
    ],
  },
  report: {
    eyebrow: "报告转换",
    title: "验证报告转 Excel",
    description: "上传表格格式的验证报告，系统将提取每条实际结果及其图片位置。",
    uploadTitle: "选择验证报告",
    endpoint: "/api/converters/report",
    supportsDocm: true,
    imageDescription: "开启后将实际结果中的图片上传到内网图床，并把位置写入 Excel。",
    rules: [
      "每个验证结果使用双列表格，包含验证结果ID、验证规程ID、验证用例ID、被测对象、实际结果、验证结论、执行人员、执行时间。",
      "实际结果按 Word 段落顺序逐行输出。图片单独成段时归属于它前面的最近一条实际结果。",
      "支持 DOCX 和 DOCM；DOCM 中的宏不会被执行。",
    ],
  },
  report_v1: {
    eyebrow: "验证报告_V1",
    title: "验证报告_V1 转 Excel",
    description: "上传表格格式的验证报告，按父项和子项提取实际结果。",
    uploadTitle: "选择 V1 验证报告",
    template: { href: "/templates/report-v1.docx?v=067", name: "验证报告_V1_输入模板.docx" },
    endpoint: "/api/converters/report-v1",
    supportsDocm: true,
    imageDescription: "开启后将实际结果中的图片上传到内网图床，并把位置写入 Excel。",
    rules: [
      "每个验证结果使用双列表格：左列字段名，右列内容。字段为验证结果ID、验证规程ID、验证用例ID、被测对象、实际结果、验证结论、执行人员、执行时间，均须填写。",
      "新增字段按首次出现的顺序追加为 Excel 列，右侧内容按纯文本保留换行。",
      "实际结果按一级编号分行，子项与父项放在同一个单元格；没有编号时按段落分行。",
      "一个验证结果对应一张表。实际结果所在单元格可以自然跨页，编号会继续转换；每条结果请使用独立段落。",
      "图片单独成段时归属于它前面的最近一条实际结果。",
      "支持 DOCX 和 DOCM；DOCM 中的宏不会被执行。",
      "开启图片解析后，同一图片资源只上传一次，但保留全部出现位置。",
    ],
  },
};

function formatFileSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function Home() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [result, setResult] = useState<ConversionResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [includeImages, setIncludeImages] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [clientError, setClientError] = useState("");
  const [activeConverter, setActiveConverter] = useState<ConverterKey>("procedure");
  const converter = CONVERTERS[activeConverter];

  const [config, setConfig] = useState({maxBytes:104857600, perMinute:18, admin:false});
  const [progress, setProgress] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    fetch("/api/converters/settings", {cache:"no-store"}).then(async r => {
      if (!r.ok) throw new Error();
      setConfig(await r.json());
    }).catch(() => setClientError("无法读取转换设置，请刷新页面。"));
  }, []);
  const mb = config.maxBytes / 1048576;
  async function saveLimits(form: HTMLFormElement) {
    const values = new FormData(form);
    const input = {maxBytes:Number(values.get("mb")) * 1048576, perMinute:Number(values.get("rate"))};
    try {
      const response = await fetch("/api/converters/settings", {method:"PUT", headers:{"Content-Type":"application/json"},body:JSON.stringify(input)});
      if (!response.ok) throw new Error();
      setConfig({...input,admin:true});
      setNotice("已保存，新任务生效");
    } catch { setNotice("保存失败，请检查管理员登录状态及输入值"); }
  }

  function acceptFile(candidate?: File) {
    setResult(null);
    setClientError("");
    if (!candidate) return;
    const extensionPattern = converter.supportsDocm ? /\.(docx|docm)$/i : /\.docx$/i;
    if (!extensionPattern.test(candidate.name)) {
      setFile(null);
      setClientError(converter.supportsDocm ? "请选择 DOCX 或 DOCM 格式的 Word 文档。" : "请选择 DOCX 格式的 Word 文档。");
      return;
    }
    if (!candidate.size) {
      setFile(null);
      setClientError("文件是空的，请保存文档后重新选择。");
      return;
    }
    if (candidate.size > config.maxBytes) {
      setFile(null);
      setClientError("文件超过 " + mb + " MB，请压缩图片或拆分文档后重试。");
      return;
    }
    setFile(candidate);
  }

  function onInputChange(event: ChangeEvent<HTMLInputElement>) {
    acceptFile(event.target.files?.[0]);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    acceptFile(event.dataTransfer.files?.[0]);
  }

  async function convert() {
    if (!file || busy) return;
    setProgress("");
    setBusy(true);
    setClientError("");
    setResult(null);
    const body = new FormData();
    body.append("file", file);
    body.append("includeImages", String(includeImages));
    try {
      const response = await fetch(converter.endpoint, { method: "POST", headers:{Accept:"application/x-ndjson"}, body });
      const payload = await readConversion(response, setProgress);
      setResult(payload);
      if (payload.status === "error" && payload.message) setClientError(payload.message);
    } catch {
      setClientError("转换连接中断。请检查网络后重新提交同一文档，仍有效的图片会自动复用。");
    } finally {
      setBusy(false);
    }
  }

  async function resolvePending(decision: "copy_all" | "cancel") {
    if (!result?.taskId || busy) return;
    setProgress("");
    setBusy(true);
    setClientError("");
    try {
      const response = await fetch("/api/converters/procedure/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept:"application/x-ndjson" },
        body: JSON.stringify({ taskId: result.taskId, decision }),
      });
      const payload = await readConversion(response, setProgress);
      setResult(payload);
      if (payload.status === "error" && payload.message) setClientError(payload.message);
    } catch {
      setClientError("确认操作失败，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setFile(null);
    setResult(null);
    setClientError("");
    if (inputRef.current) inputRef.current.value = "";
  }

  function changeConverter(key: ConverterKey) {
    if (key === activeConverter || busy) return;
    reset();
    setRulesOpen(false);
    setIncludeImages(false);
    setActiveConverter(key);
  }

  const success = result?.status === "success";

  return (
    <div className="procedure-tools">
      <Sidebar active={activeConverter} onChange={changeConverter} />
      <div className="main-content">
        <section className={`hero${rulesOpen ? " rules-are-open" : ""}`}>
          <div className="hero-heading">
            <div>
              <p className="eyebrow">{converter.eyebrow}</p>
              <h1>{converter.title}</h1>
              <p className="hero-copy">{converter.description}</p>
            </div>
            <button
              className="rules-button"
              type="button"
              aria-expanded={rulesOpen}
              aria-controls="conversion-rules"
              onClick={() => setRulesOpen((open) => !open)}
            >
              导入格式与转换规则
              <span className="rules-chevron" aria-hidden="true">⌄</span>
            </button>
          </div>
          {config.admin && <details className="workspace-card">
            <summary>转换设置（管理员）</summary>
            <form onSubmit={event=>{event.preventDefault(); void saveLimits(event.currentTarget);}}>
              <label>单文件上限（MB） <input type="number" name="mb" min="1" max="500" required defaultValue={mb} /></label>{" "}
              <label>共享上传速度（张/分钟） <input type="number" name="rate" min="1" max="60" required defaultValue={config.perMinute} /></label>{" "}
              <button type="submit" className="secondary-button">保存设置</button> <span role="status">{notice}</span>
              <p>所有转换用户共用上传额度。建议低于图床账号的每分钟限额。</p>
            </form>
          </details>}
          {converter.template && (
            <p className="template-download">
              <a className="secondary-button" href={converter.template.href} download={converter.template.name}><DownloadIcon />下载输入模板</a>
              <span>无底色简洁表格，保留字段名和自动编号后填写。</span>
            </p>
          )}
          {rulesOpen && (
            <div className="rules-panel" id="conversion-rules">
              <div className="rules-panel-heading">
                <strong>{converter.eyebrow}规则</strong>
                <span>当前转换将严格按照以下规则执行</span>
              </div>
              <ol>
                {converter.rules.map((rule) => <li key={rule}>{rule}</li>)}
              </ol>
            </div>
          )}
        </section>

        <section className="workspace-card" aria-labelledby="upload-title">
          <div className="section-heading">
            <div>
              <h2 id="upload-title">{converter.uploadTitle}</h2>
              <p>支持单个 {converter.supportsDocm ? "DOCX 或 DOCM" : "DOCX"} 文件，最大 {mb} MB。</p>
            </div>
            <span className="step-label">第 1 步</span>
          </div>

          {!file ? (
            <div
              className={`drop-zone${dragging ? " is-dragging" : ""}${clientError ? " has-error" : ""}`}
              onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
            >
              <span className="upload-icon"><UploadIcon /></span>
              <strong>拖放 Word 文档到这里</strong>
              <span>或</span>
              <button className="secondary-button" type="button" onClick={() => inputRef.current?.click()}>选择文件</button>
              <input ref={inputRef} type="file" accept={converter.supportsDocm ? ".docx,.docm,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-word.document.macroEnabled.12" : ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"} onChange={onInputChange} hidden />
            </div>
          ) : (
            <div className="selected-file">
              <span className="file-icon"><DocumentIcon /></span>
              <div className="file-meta">
                <strong>{file.name}</strong>
                <span>{formatFileSize(file.size)}</span>
              </div>
              <button className="icon-button" type="button" aria-label="移除文件" onClick={reset} disabled={busy}><CloseIcon /></button>
            </div>
          )}

          {clientError && <div className="message message-error" role="alert">{clientError}</div>}

          {busy && progress && <p role="status">{progress}</p>}
          <label className={`image-option${busy ? " is-disabled" : ""}`}>
            <input
              type="checkbox"
              checked={includeImages}
              onChange={(event) => setIncludeImages(event.target.checked)}
              disabled={busy}
            />
            <span className="image-option-control" aria-hidden="true" />
            <span>
              <strong>解析文档图片</strong>
              <small>{converter.imageDescription}</small>
            </span>
          </label>

          <div className="action-row">
              <p>严重的结构或对应关系错误会停止转换；非标准编号会提示具体位置，并按兼容规则继续转换。</p>
            <button className="primary-button" type="button" onClick={convert} disabled={!file || busy}>
              {busy ? <><span className="spinner" />{includeImages ? "正在解析并上传图片" : "正在解析"}</> : "开始转换"}
            </button>
          </div>
        </section>

        {activeConverter === "procedure" && result?.status === "needs_confirmation" && (
          <section className="workspace-card warning-card">
            <div className="section-heading">
              <div>
                <p className="eyebrow warning-eyebrow">需要确认</p>
                <h2>一条合格判据引用了多个步骤</h2>
                <p>请确认是否将判据复制到识别到的所有步骤行。</p>
              </div>
            </div>
            <div className="pending-list">
              {result.pendingCriteria?.map((item) => (
                <article key={item.id}>
                  <span>{item.functionName}</span>
                  <p>{item.text}</p>
                  <small>对应步骤：{item.candidateSteps.join("、")}</small>
                </article>
              ))}
            </div>
            <div className="confirm-actions">
              <button className="secondary-button" type="button" onClick={() => resolvePending("cancel")} disabled={busy}>取消转换</button>
              <button className="primary-button" type="button" onClick={() => resolvePending("copy_all")} disabled={busy}>复制到所有对应步骤</button>
            </div>
          </section>
        )}

        {result?.status === "error" && result.warnings?.length ? (
          <section className="workspace-card error-card" role="alert">
            <p className="eyebrow error-eyebrow">解析已停止</p>
            <h2>文档中有内容无法可靠识别</h2>
            <div className="warning-list">
              {result.warnings.map((warning, index) => (
                <article key={`${warning.code}-${index}`}>
                  <strong>{warning.message}</strong>
                  {warning.functionName && <span>所在功能：{warning.functionName}</span>}
                  {warning.sourceText && <code>{warning.sourceText}</code>}
                </article>
              ))}
            </div>
            <button className="secondary-button" type="button" onClick={reset}>重新选择文件</button>
          </section>
        ) : null}

        {success && result.warnings?.length ? (
          <section className="workspace-card warning-card" role="status">
            <p className="eyebrow warning-eyebrow">已兼容转换</p>
            <h2>部分编号格式已自动规范</h2>
            <p>Excel 已正常生成。以下内容未采用约定的编号类型，系统已根据类型栈、层级和文档顺序继续转换。</p>
            <div className="warning-list">
              {result.warnings.map((warning, index) => (
                <article key={`${warning.code}-${index}`}>
                  <strong>{warning.message}</strong>
                  {warning.functionName && <span>所在功能：{warning.functionName}</span>}
                  {warning.sourceText && <code>{warning.sourceText}</code>}
                </article>
              ))}
            </div>
          </section>
        ) : null}

        {success && (result.preview || result.tablePreview) && (
          <section className="workspace-card result-card">
            <div className="result-heading">
              <div className="success-title">
                <span className="success-icon"><CheckIcon /></span>
                <div>
                  <p className="eyebrow success-eyebrow">转换完成</p>
                  <h2>Excel 已准备好</h2>
                </div>
              </div>
              <div className="result-downloads">
                <a className="primary-button download-button" href={`/api/conversions/${result.taskId}/download`}>
                  <DownloadIcon />下载完整 Excel
                </a>
                {activeConverter === "procedure_split_thought" && (
                  <a className="secondary-button download-button" href={`/api/conversions/${result.taskId}/download?format=word`}>
                    <DownloadIcon />下载剥离版本 Word
                  </a>
                )}
              </div>
            </div>

            <div className="result-stats">
              <span><strong>{result.functionCount}</strong> 个验证功能</span>
              <span><strong>{result.stepCount}</strong> {result.rowLabel ?? "行验证步骤"}</span>
              {typeof result.imagePlacementCount === "number" && <span><strong>{result.imagePlacementCount}</strong> 个图片位置</span>}
              {typeof result.uploadedAssetCount === "number" && <span><strong>{result.uploadedAssetCount}</strong> 个图片文件</span>}
              <span>预览前 {(result.preview ?? result.tablePreview ?? []).length} 个行组</span>
            </div>

            <div className="preview-heading">
              <div>
                <h3>转换结果预览</h3>
                <p>预览内容与下载文件使用同一份解析结果。</p>
              </div>
            </div>
            {result.preview ? <PreviewTable groups={result.preview} /> : (
              <GenericPreviewTable headers={result.previewHeaders ?? []} groups={result.tablePreview ?? []} />
            )}
          </section>
        )}
      </div>
    </div>
  );
}
