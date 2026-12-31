import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { link, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

export const secretPrefix = "svn1:";

// Keep the wrapping key outside both the database and the built application.
async function wrappingKey(create: boolean) {
  const dir = resolve(/* turbopackIgnore: true */ process.cwd(), "var", "svn-keys");
  const file = join(dir, "master.key");
  async function read() {
    const key = await readFile(file);
    if (key.length !== 32) throw new Error("SVN 密钥文件格式无效");
    return key;
  }
  try {
    return await read();
  } catch (error) {
    if (!create || (error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  await mkdir(dir, { recursive: true, mode: 0o700 });
  // Publish a complete file exclusively, even if several workers start together.
  const temp = join(dir, randomBytes(16).toString("hex") + ".tmp");
  await writeFile(temp, randomBytes(32), { flag: "wx", mode: 0o600, flush: true });
  try {
    await link(temp, file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  } finally {
    await unlink(temp);
  }
  return read();
}

export async function sealSecret(id: number, secret: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", await wrappingKey(true), iv);
  cipher.setAAD(Buffer.from(secretPrefix + id));
  const data = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return secretPrefix + Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

export async function openSecret(id: number, value: string) {
  if (!value.startsWith(secretPrefix)) throw new Error("旧版 SVN 采集密钥需更换");
  const data = Buffer.from(value.slice(secretPrefix.length), "base64");
  if (data.length !== 12 + 16 + 64) throw new Error("SVN 采集密钥格式无效");
  const cipher = createDecipheriv("aes-256-gcm", await wrappingKey(false), data.subarray(0,12));
  cipher.setAAD(Buffer.from(secretPrefix + id));
  cipher.setAuthTag(data.subarray(12,28));
  return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString("utf8");
}
