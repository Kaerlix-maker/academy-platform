import { describe, expect, it } from "vitest";
import { algiersLocalToIso, isoToAlgiersLocal } from "@/lib/time";
import { assignmentSchema, gradeSchema } from "@/lib/validation";

describe("Algeria time", () => {
  it("reads a datetime-local value as UTC+1", () => {
    expect(algiersLocalToIso("2026-11-03T18:00")).toBe("2026-11-03T17:00:00.000Z");
  });
  it("round-trips for pre-filling the field", () => {
    expect(isoToAlgiersLocal("2026-11-03T17:00:00.000Z")).toBe("2026-11-03T18:00");
    expect(isoToAlgiersLocal(null)).toBe("");
  });
  it("rejects malformed input", () => {
    expect(algiersLocalToIso("03/11/2026 18:00")).toBeNull();
    expect(algiersLocalToIso("2026-13-40T99:99")).toBeNull();
  });
});

describe("assignmentSchema", () => {
  it("accepts a full assignment", () => {
    const r = assignmentSchema.parse({ title: "تمرين 1", dueAt: "2026-11-03T18:00", maxScore: "20" });
    expect(r.maxScore).toBe(20);
  });
  it("rejects zero max score and bad dates", () => {
    expect(assignmentSchema.safeParse({ title: "تمرين", maxScore: "0" }).success).toBe(false);
    expect(assignmentSchema.safeParse({ title: "تمرين", maxScore: "20", dueAt: "غدًا" }).success).toBe(false);
  });
});

describe("gradeSchema", () => {
  it("accepts decimals like 14.5", () => {
    expect(gradeSchema.parse({ score: "14.5" }).score).toBe(14.5);
  });
  it("rejects negative scores", () => {
    expect(gradeSchema.safeParse({ score: "-1" }).success).toBe(false);
  });
});
