import { describe, expect, it } from "vitest";
import { checkFile, isAllowedVideoUrl, storageKey, youtubeEmbed, MAX_FILE_BYTES } from "@/lib/media";

describe("checkFile", () => {
  it("accepts a normal PDF", () => {
    expect(checkFile({ size: 2000, type: "application/pdf" })).toBeNull();
  });
  it("rejects HTML, executables and unknown types", () => {
    expect(checkFile({ size: 10, type: "text/html" })).toMatch(/غير مسموح/);
    expect(checkFile({ size: 10, type: "application/x-msdownload" })).toMatch(/غير مسموح/);
    expect(checkFile({ size: 10, type: "" })).toMatch(/غير مسموح/);
  });
  it("rejects empty and oversized files", () => {
    expect(checkFile({ size: 0, type: "application/pdf" })).toMatch(/فارغ/);
    expect(checkFile({ size: MAX_FILE_BYTES + 1, type: "application/pdf" })).toMatch(/10/);
  });
});

describe("storageKey", () => {
  it("never puts the user's file name in the path", () => {
    const key = storageKey("c", "l", "../../درس ١ <script>.PDF", "abc");
    expect(key).toBe("c/l/abc.pdf");
  });
  it("falls back when there is no extension", () => {
    expect(storageKey("c", "l", "notes", "r")).toBe("c/l/r.bin");
  });
});

describe("video links", () => {
  it("accepts known https hosts only", () => {
    expect(isAllowedVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe(true);
    expect(isAllowedVideoUrl("https://drive.google.com/file/d/x/view")).toBe(true);
    expect(isAllowedVideoUrl("http://youtube.com/watch?v=x")).toBe(false);
    expect(isAllowedVideoUrl("https://evil.example/youtube.com/")).toBe(false);
    expect(isAllowedVideoUrl("javascript:alert(1)")).toBe(false);
  });
  it("builds a no-cookie embed for YouTube links", () => {
    expect(youtubeEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(youtubeEmbed("https://youtu.be/dQw4w9WgXcQ")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(youtubeEmbed("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  });
  it("does not embed other hosts or malformed ids", () => {
    expect(youtubeEmbed("https://drive.google.com/file/d/x/view")).toBeNull();
    expect(youtubeEmbed("https://www.youtube.com/watch?v=<bad>")).toBeNull();
    expect(youtubeEmbed("not a url")).toBeNull();
  });
});
