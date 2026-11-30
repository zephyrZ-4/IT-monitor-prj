"use client";

import { useEffect, useState } from "react";
import { MAX_TICKET_IMAGES, MAX_TICKET_IMAGE_BYTES, TICKET_IMAGE_ACCEPT } from "@/lib/ticket-types";

export function TicketDescription({ description, onDescriptionChange, images, onImagesChange }: {
  description: string; onDescriptionChange: (value: string) => void; images: File[]; onImagesChange: (value: File[]) => void;
}) {
  const [error, setError] = useState("");
  const [previews, setPreviews] = useState<string[]>([]);
  useEffect(() => {
    const urls = images.map(file => URL.createObjectURL(file));
    setPreviews(urls);
    return () => urls.forEach(url => URL.revokeObjectURL(url));
  }, [images]);

  function add(files: File[]) {
    setError("");
    if (images.length + files.length > MAX_TICKET_IMAGES) { setError("每单最多上传 3 张图片，请减少选择数量"); return; }
    if (files.some(file => !TICKET_IMAGE_ACCEPT.split(",").includes(file.type))) { setError("请选择 PNG、JPEG、WebP 或 GIF 图片"); return; }
    if (files.some(file => !file.size || file.size > MAX_TICKET_IMAGE_BYTES)) { setError("每张图片最多 5 MB"); return; }
    onImagesChange([...images, ...files]);
  }

  return <div className="ticket-description" onPaste={event => {
    const files = Array.from(event.clipboardData.items).filter(item => item.kind === "file" && item.type.startsWith("image/")).map(item => item.getAsFile()).filter((file): file is File => file !== null);
    if (files.length) { event.preventDefault(); add(files); }
  }}>
    <label className="field"><span>详细描述 *</span><textarea className="textarea ticket-description-input" rows={8} value={description} onChange={event => onDescriptionChange(event.target.value)} maxLength={10000} placeholder="请详细描述需要处理的内容，可在此粘贴截图。" required/></label>
    <div className="field ticket-image-upload"><label>图片附件（可选，最多 3 张）</label>
      <input className="input" type="file" accept={TICKET_IMAGE_ACCEPT} multiple onChange={event => { add(Array.from(event.target.files ?? [])); event.target.value = ""; }}/>
      <small className="muted">支持粘贴截图或选择图片，每张最多 5 MB。已选择 {images.length}/3 张。</small>
    </div>
    <div className="ticket-image-list">
      {images.map((file, index) => <div className="ticket-image" key={index}>
        {previews[index] && <img src={previews[index]} alt={file.name}/>}
        <span title={file.name}>{file.name}</span>
        <button className="btn danger" type="button" onClick={() => { onImagesChange(images.filter((_, position) => index !== position)); setError(""); }}>移除</button>
      </div>)}
    </div>
    {error && <p className="notice error" role="alert">{error}</p>}
  </div>;
}
