// Skipped unless R2_TEST=1.
// Local:  moto_server -p 5055 &   R2_TEST=1 npx vitest run tests/integration
// Real R2 (activation-day smoke test): R2_TEST=1 R2_TEST_STRICT=1 with R2_TEST_ENDPOINT,
// R2_TEST_BUCKET, R2_TEST_KEY, R2_TEST_SECRET set. Strict mode also checks signatures,
// which the emulator does not verify.
import { beforeAll, describe, expect, it } from "vitest";

const enabled = process.env.R2_TEST === "1";
const strict = process.env.R2_TEST_STRICT === "1";
const ENDPOINT = process.env.R2_TEST_ENDPOINT ?? "http://127.0.0.1:5055";
const BUCKET = process.env.R2_TEST_BUCKET ?? "videos";
const KEY = process.env.R2_TEST_KEY ?? "test";
const SECRET = process.env.R2_TEST_SECRET ?? "test";

describe.skipIf(!enabled)("r2 (S3 emulator)", () => {
  let r2: typeof import("@/lib/r2");
  beforeAll(async () => {
    Object.assign(process.env, {
      R2_ENDPOINT: ENDPOINT, R2_BUCKET: BUCKET, R2_ACCESS_KEY_ID: KEY, R2_SECRET_ACCESS_KEY: SECRET, R2_REGION: strict ? "auto" : "us-east-1",
    });
    r2 = await import("@/lib/r2");
    if (!strict) {
      const { AwsClient } = await import("aws4fetch");
      const c = new AwsClient({ accessKeyId: KEY, secretAccessKey: SECRET, service: "s3", region: "us-east-1" });
      await c.fetch(`${ENDPOINT}/${BUCKET}`, { method: "PUT" }); // create the emulator bucket
    }
  });

  it("is enabled when configured", () => {
    expect(r2.videoEnabled()).toBe(true);
  });

  it("multipart upload with presigned parts, then ranged playback with a presigned GET", { timeout: 30_000 }, async () => {
    const key = `class/lesson/${crypto.randomUUID()}.mp4`;
    const partA = new Uint8Array(5 * 1024 * 1024).fill(65); // S3 minimum part size is 5 MB (except the last)
    const partB = new Uint8Array(1234).fill(66);
    const uploadId = await r2.createMultipart(key, "video/mp4");
    const parts = [];
    for (const [n, body] of [[1, partA], [2, partB]] as const) {
      const url = await r2.presignPart(key, uploadId, n);
      const res = await fetch(url, { method: "PUT", body }); // what the browser does
      expect(res.ok).toBe(true);
      parts.push({ n, etag: res.headers.get("etag")! });
    }
    await r2.completeMultipart(key, uploadId, parts);
    expect(await r2.objectSize(key)).toBe(partA.length + partB.length);

    const get = await r2.presignGet(key, 60);
    const ranged = await fetch(get, { headers: { Range: "bytes=5242879-5242881" } }); // video seeking
    expect(ranged.status).toBe(206);
    expect(new TextDecoder().decode(await ranged.arrayBuffer())).toBe("ABB");

    if (strict) {
      const tampered = get.replace(/X-Amz-Signature=[0-9a-f]+/, "X-Amz-Signature=" + "0".repeat(64));
      expect((await fetch(tampered)).status).toBe(403); // a forged link is refused
      const expired = await r2.presignGet(key, 1);
      await new Promise((r) => setTimeout(r, 2500));
      expect((await fetch(expired)).status).toBe(403); // an old link stops working
    }

    await r2.deleteObject(key);
    expect(await r2.objectSize(key)).toBeNull();
  });

  it("abort leaves nothing behind", { timeout: 30_000 }, async () => {
    const key = `class/lesson/${crypto.randomUUID()}.mp4`;
    const uploadId = await r2.createMultipart(key, "video/mp4");
    await r2.abortMultipart(key, uploadId);
    await expect(r2.completeMultipart(key, uploadId, [{ n: 1, etag: '"x"' }])).rejects.toThrow();
  });
});
