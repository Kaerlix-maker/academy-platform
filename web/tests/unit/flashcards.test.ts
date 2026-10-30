import { describe, expect, it } from "vitest";
import { intervalLabel, parseCards, sm2Next } from "@/lib/flashcards";

describe("parseCards", () => {
  it("reads front | back per line, skips empty lines, reports bad lines", () => {
    const r = parseCards("قانون نيوتن الثاني | F = m·a\n\nثورة التحرير\t1954\nسطر بلا فاصل\n | بلا وجه");
    expect(r.cards).toEqual([{ front: "قانون نيوتن الثاني", back: "F = m·a" }, { front: "ثورة التحرير", back: "1954" }]);
    expect(r.bad).toEqual([4, 5]);
  });
  it("keeps later | in the back", () => {
    expect(parseCards("|x| | القيمة المطلقة").cards).toEqual([]); // empty front
    expect(parseCards("القيمة المطلقة | |x|").cards[0]).toEqual({ front: "القيمة المطلقة", back: "|x|" });
  });
});

describe("sm2Next matches the database (public.sm2_next)", () => {
  it.each([
    [2.5, 0, 0, 2, 1], [2.5, 1, 1, 2, 3], [2.5, 3, 2, 2, 7.5], [2.5, 7.5, 3, 0, 0.007], [2.5, 0, 0, 3, 3], [3.5, 300, 9, 3, 365],
  ] as const)("ease %s interval %s reps %s grade %s -> %s days", (e, i, r, g, want) => {
    expect(sm2Next(e, i, r, g).interval).toBe(want);
  });
  it("labels", () => {
    expect(intervalLabel(0.007)).toBe("بعد 10 دقائق");
    expect(intervalLabel(1)).toBe("غدًا");
    expect(intervalLabel(7.5)).toBe("بعد 8 أيام");
  });
});
