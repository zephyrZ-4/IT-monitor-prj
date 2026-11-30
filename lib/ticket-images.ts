import { MAX_TICKET_IMAGE_BYTES, MAX_TICKET_IMAGES } from "@/lib/ticket-types";

export type TicketImage = { filename: string; contentType: string; bytes: Buffer };

export async function readTicketImages(files: FormDataEntryValue[]): Promise<TicketImage[]> {
  if (files.length > MAX_TICKET_IMAGES) throw new Error("每单最多上传 3 张图片");
  return Promise.all(files.map(async file => {
    if (!(file instanceof File) || !file.size || file.size > MAX_TICKET_IMAGE_BYTES) throw new Error("每张图片大小须在 1 字节至 5 MB 之间");
    const bytes = Buffer.from(await file.arrayBuffer());
    let contentType: string;
    if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) contentType = "image/png";
    else if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) contentType = "image/jpeg";
    else if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") contentType = "image/webp";
    else if (["GIF87a", "GIF89a"].includes(bytes.toString("ascii", 0, 6))) contentType = "image/gif";
    else throw new Error("图片格式须为 PNG、JPEG、WebP 或 GIF");
    return { filename: file.name.replace(/[\x00-\x1f\x7f]/g, "").slice(0, 200) || "image", contentType, bytes };
  }));
}
