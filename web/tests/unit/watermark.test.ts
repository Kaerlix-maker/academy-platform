import { describe, expect, it } from "vitest";
import { studentCode } from "@/lib/watermark";

describe("studentCode", () => {
  it("is the first 8 hex chars of the id, upper case (matches the admin search)", () => {
    expect(studentCode("a1b2c3d4-e5f6-7890-abcd-ef0123456789")).toBe("A1B2C3D4");
  });
});
