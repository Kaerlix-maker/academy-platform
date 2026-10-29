import { describe, expect, it } from "vitest";
import { groupByChapter, type BankRow } from "@/components/bank-list";

const row = (o: Partial<BankRow>): BankRow => ({
  id: Math.random().toString(), kind: "exercise", chapter: "", title: "ت", exam_year: null,
  statement_path: "x", solution_path: null, solution_visible: false, is_published: true, ...o,
});

describe("groupByChapter", () => {
  it("groups by chapter, puts items without a chapter last, exercises before exams, newest exam first", () => {
    const g = groupByChapter([
      row({ chapter: "", title: "حر" }),
      row({ chapter: "الدوال", kind: "exam", exam_year: 2021, title: "BAC 2021" }),
      row({ chapter: "الدوال", kind: "exam", exam_year: 2023, title: "BAC 2023" }),
      row({ chapter: "الدوال", title: "تمرين 1" }),
      row({ chapter: "الاحتمالات", title: "تمرين أ" }),
    ]);
    expect(g.map((x) => x.chapter)).toEqual(["الاحتمالات", "الدوال", "بدون فصل"]);
    expect(g[1].items.map((x) => x.title)).toEqual(["تمرين 1", "BAC 2023", "BAC 2021"]);
  });
});
