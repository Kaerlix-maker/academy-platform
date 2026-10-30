import { describe, expect, it } from "vitest";
import { safeNext } from "@/lib/safe-redirect";

describe("safeNext", () => {
  it("keeps internal paths", () => {
    expect(safeNext("/teacher")).toBe("/teacher");
    expect(safeNext("/student/classes/abc?tab=1#x")).toBe("/student/classes/abc?tab=1#x");
  });
  it.each([
    "//evil.com", "/\\evil.com", "/\\/evil.com", "/\t/evil.com", "/\n/evil.com", " /evil", "https://evil.com",
    "javascript:alert(1)", "evil.com", "", null, undefined, 42, "/" + "a".repeat(600),
  ])("rejects %j", (v) => {
    expect(safeNext(v)).toBe("/dashboard");
  });
});
