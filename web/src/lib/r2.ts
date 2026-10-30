// Video storage on Cloudflare R2 (S3-compatible), server side only.
// Off until the four R2_* secrets are set on the Worker: then videoEnabled() is true.
// Video bytes never pass through the Worker: the browser uploads parts straight to
// R2 with presigned URLs, and plays videos from short-lived presigned GET links.
import { AwsClient } from "aws4fetch";

type Config = { endpoint: string; bucket: string; client: AwsClient };

function config(): Config | null {
  const endpoint = process.env.R2_ENDPOINT?.replace(/\/+$/, "");
  const bucket = process.env.R2_BUCKET;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  const client = new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: process.env.R2_REGION || "auto" });
  return { endpoint, bucket, client };
}

export function videoEnabled() {
  return config() !== null;
}

function need(): Config {
  const c = config();
  if (!c) throw new Error("video storage is not configured");
  return c;
}

const objectUrl = (c: Config, key: string) =>
  `${c.endpoint}/${c.bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;

async function presign(url: string, method: string, seconds: number) {
  const c = need();
  const u = new URL(url);
  u.searchParams.set("X-Amz-Expires", String(seconds));
  const signed = await c.client.sign(u.toString(), { method, aws: { signQuery: true } });
  return signed.url;
}

async function call(url: string, init: RequestInit) {
  const res = await need().client.fetch(url, init);
  if (!res.ok) throw new Error(`R2 ${init.method} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res;
}

export async function createMultipart(key: string, contentType: string): Promise<string> {
  const c = need();
  const res = await call(`${objectUrl(c, key)}?uploads`, { method: "POST", headers: { "Content-Type": contentType } });
  const id = /<UploadId>([^<]+)<\/UploadId>/.exec(await res.text())?.[1];
  if (!id) throw new Error("R2 did not return an UploadId");
  return id;
}

export function presignPart(key: string, uploadId: string, partNumber: number, seconds = 3600) {
  const c = need();
  return presign(`${objectUrl(c, key)}?partNumber=${partNumber}&uploadId=${encodeURIComponent(uploadId)}`, "PUT", seconds);
}

export async function completeMultipart(key: string, uploadId: string, parts: { n: number; etag: string }[]) {
  const c = need();
  const body =
    "<CompleteMultipartUpload>" +
    [...parts]
      .sort((a, b) => a.n - b.n)
      .map((p) => `<Part><PartNumber>${p.n}</PartNumber><ETag>${p.etag.replace(/[<>&]/g, "")}</ETag></Part>`)
      .join("") +
    "</CompleteMultipartUpload>";
  const res = await call(`${objectUrl(c, key)}?uploadId=${encodeURIComponent(uploadId)}`, { method: "POST", body });
  const text = await res.text(); // S3 can answer 200 with an <Error> body
  if (text.includes("<Error>")) throw new Error(`R2 complete failed: ${text.slice(0, 300)}`);
}

export async function abortMultipart(key: string, uploadId: string) {
  const c = need();
  await need().client.fetch(`${objectUrl(c, key)}?uploadId=${encodeURIComponent(uploadId)}`, { method: "DELETE" });
}

export async function objectSize(key: string): Promise<number | null> {
  const c = need();
  const res = await need().client.fetch(objectUrl(c, key), { method: "HEAD" });
  if (!res.ok) return null;
  return Number(res.headers.get("content-length") ?? 0);
}

export function presignGet(key: string, seconds = 3 * 3600) {
  return presign(objectUrl(need(), key), "GET", seconds);
}

export async function deleteObject(key: string) {
  const c = need();
  await need().client.fetch(objectUrl(c, key), { method: "DELETE" });
}

// 16 MB parts: a 2 GB lesson is 128 parts; a lost connection costs one part.
// (R2_PART_SIZE lets tests use smaller parts; S3 requires at least 5 MB.)
export const PART_SIZE = Math.max(5 * 1024 * 1024, Number(process.env.R2_PART_SIZE) || 16 * 1024 * 1024);
export const MAX_VIDEO_BYTES = 6 * 1024 * 1024 * 1024; // 6 GB per file
export const partCount = (size: number) => Math.max(1, Math.ceil(size / PART_SIZE));
