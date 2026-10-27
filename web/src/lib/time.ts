// Algeria uses UTC+01:00 all year (no daylight saving).
const TZ = "Africa/Algiers";

// "2026-11-03T18:00" typed in a datetime-local field, read as Algeria time.
export function algiersLocalToIso(local: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
  const d = new Date(`${local}:00+01:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// Inverse, to pre-fill a datetime-local field.
export function isoToAlgiersLocal(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(new Date(iso).getTime() + 60 * 60 * 1000);
  return d.toISOString().slice(0, 16);
}

const fmt = new Intl.DateTimeFormat("ar-DZ", {
  timeZone: TZ,
  weekday: "long",
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});

export function formatAlgiers(iso: string) {
  return fmt.format(new Date(iso));
}
