// Groups a student's upcoming events (live sessions, assignment deadlines) by
// day in Algeria time, soonest first. Pure, so it can be unit tested.

const dayKeyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Algiers", year: "numeric", month: "2-digit", day: "2-digit" });
const dayLabelFmt = new Intl.DateTimeFormat("ar-DZ", { timeZone: "Africa/Algiers", weekday: "long", day: "numeric", month: "long" });
const timeFmt = new Intl.DateTimeFormat("ar-DZ", { timeZone: "Africa/Algiers", hour: "2-digit", minute: "2-digit" });

export const dayKey = (d: Date) => dayKeyFmt.format(d); // "2026-11-03"

export type ScheduleItem =
  | { kind: "live"; id: string; title: string; className: string; at: string; durationMin: number; url: string; live: boolean }
  | { kind: "due"; id: string; title: string; className: string; at: string; done: boolean; late: boolean };

export type ScheduleDay = { key: string; label: string; items: (ScheduleItem & { time: string })[] };

export function buildSchedule(items: ScheduleItem[], now = new Date()): ScheduleDay[] {
  const today = dayKey(now);
  const tomorrow = dayKey(new Date(now.getTime() + 86_400_000));
  const days = new Map<string, ScheduleDay>();
  for (const it of [...items].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime())) {
    const d = new Date(it.at);
    const key = dayKey(d);
    if (!days.has(key)) {
      const label = key === today ? "اليوم" : key === tomorrow ? "غدًا" : dayLabelFmt.format(d);
      days.set(key, { key, label, items: [] });
    }
    days.get(key)!.items.push({ ...it, time: timeFmt.format(d) });
  }
  return [...days.values()];
}
