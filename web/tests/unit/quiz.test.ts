import { describe, expect, it } from "vitest";
import { questionSchema } from "@/lib/validation";

const base = { prompt: "2+2؟", choices: ["3", "4", "", "", "", ""], correct: "1" };

describe("questionSchema", () => {
  it("keeps filled choices and the right answer", () => {
    expect(questionSchema.parse(base)).toEqual({ prompt: "2+2؟", chapter: "", choices: ["3", "4"], correct: 1 });
  });
  it("re-indexes the right answer when an empty choice sits before it", () => {
    const r = questionSchema.parse({ ...base, choices: ["3", "", "5", "4", "", ""], correct: "3" });
    expect(r).toEqual({ prompt: "2+2؟", chapter: "", choices: ["3", "5", "4"], correct: 2 });
  });
  it("keeps the chapter (trimmed) for adaptive practice", () => {
    expect(questionSchema.parse({ ...base, chapter: "  الاحتمالات " }).chapter).toBe("الاحتمالات");
  });
  it("needs two choices, a prompt, and a filled correct answer", () => {
    expect(questionSchema.safeParse({ ...base, choices: ["4", "", "", "", "", ""], correct: "0" }).success).toBe(false);
    expect(questionSchema.safeParse({ ...base, prompt: "  " }).success).toBe(false);
    expect(questionSchema.safeParse({ ...base, correct: "2" }).success).toBe(false); // empty choice marked correct
    expect(questionSchema.safeParse({ ...base, correct: "" }).success).toBe(false);
  });
});
