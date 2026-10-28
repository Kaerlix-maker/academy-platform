import { describe, expect, it } from "vitest";
import { upcomingSessions } from "@/components/live-sessions";
import { liveSessionSchema } from "@/lib/validation";

const base = { id: "x", title: "حصة", duration_min: 60, meeting_url: "https://meet.google.com/abc" };
const now = new Date("2026-11-03T17:00:00Z");
const at = (min: number) => new Date(now.getTime() + min * 60_000).toISOString();

describe("upcomingSessions", () => {
  it("hides ended sessions, marks live ones, sorts soonest first", () => {
    const list = upcomingSessions(
      [
        { ...base, id: "later", starts_at: at(120) },
        { ...base, id: "ended", starts_at: at(-90) },
        { ...base, id: "running", starts_at: at(-30) },
        { ...base, id: "soon", starts_at: at(10) },
      ],
      now,
    );
    expect(list.map((s) => s.id)).toEqual(["running", "soon", "later"]);
    expect(list.map((s) => s.live)).toEqual([true, true, false]); // opens 15 minutes early
  });
});

describe("liveSessionSchema", () => {
  const ok = { title: "مراجعة", startsAt: "2026-11-03T18:00", durationMin: "60", meetingUrl: "https://meet.google.com/abc-defg-hij" };
  it("accepts Meet, Jitsi and Zoom links", () => {
    for (const url of ["https://meet.google.com/abc", "https://meet.jit.si/Room1", "https://us05web.zoom.us/j/1"]) {
      expect(liveSessionSchema.safeParse({ ...ok, meetingUrl: url }).success).toBe(true);
    }
  });
  it("rejects other hosts, http and bad durations", () => {
    expect(liveSessionSchema.safeParse({ ...ok, meetingUrl: "https://evil.example/meet.google.com/" }).success).toBe(false);
    expect(liveSessionSchema.safeParse({ ...ok, meetingUrl: "http://meet.google.com/abc" }).success).toBe(false);
    expect(liveSessionSchema.safeParse({ ...ok, durationMin: "5" }).success).toBe(false);
    expect(liveSessionSchema.safeParse({ ...ok, startsAt: "demain" }).success).toBe(false);
  });
});
