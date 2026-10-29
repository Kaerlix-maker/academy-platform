import { describe, expect, it } from "vitest";
import { buildSchedule, dayKey, type ScheduleItem } from "@/lib/schedule";

// 23:30 UTC on 3 Nov = 00:30 on 4 Nov in Algeria (UTC+1)
const now = new Date("2026-11-03T23:30:00Z");

describe("schedule", () => {
  it("uses Algeria days, not UTC days", () => {
    expect(dayKey(now)).toBe("2026-11-04");
  });
  it("groups by day with today / tomorrow labels, soonest first", () => {
    const items: ScheduleItem[] = [
      { kind: "due", id: "a", title: "واجب", className: "رياضيات", at: "2026-11-06T09:00:00Z", done: false, late: false },
      { kind: "live", id: "l2", title: "حصة 2", className: "فيزياء", at: "2026-11-04T18:00:00Z", durationMin: 60, url: "https://meet.jit.si/x", live: false },
      { kind: "live", id: "l1", title: "حصة 1", className: "رياضيات", at: "2026-11-04T08:00:00Z", durationMin: 60, url: "https://meet.jit.si/y", live: false },
      { kind: "due", id: "b", title: "واجب 2", className: "رياضيات", at: "2026-11-05T10:00:00Z", done: true, late: false },
    ];
    const days = buildSchedule(items, now);
    expect(days.map((d) => d.label.slice(0, 5))).toEqual(["اليوم", "غدًا", days[2].label.slice(0, 5)]);
    expect(days[0].items.map((i) => i.id)).toEqual(["l1", "l2"]);
    expect(days[2].key).toBe("2026-11-06");
  });
});
