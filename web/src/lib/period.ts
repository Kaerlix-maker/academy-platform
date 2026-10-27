// Subscription periods are calendar months in Algeria time, stored as the
// first day of the month ("2026-11-01"), matching public.current_period().

export function periodOf(date: Date): string {
  const algiers = new Date(date.getTime() + 60 * 60 * 1000); // UTC+1, no DST
  return `${algiers.getUTCFullYear()}-${String(algiers.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

export function nextPeriod(period: string): string {
  const [y, m] = period.split("-").map(Number);
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  return `${ny}-${String(nm).padStart(2, "0")}-01`;
}

const monthFmt = new Intl.DateTimeFormat("ar-DZ", { month: "long", year: "numeric", timeZone: "UTC" });

export function formatPeriod(period: string): string {
  return monthFmt.format(new Date(`${period}T00:00:00Z`));
}

export type PaymentStatus = "pending" | "confirmed" | "rejected";

export const STATUS_LABEL: Record<PaymentStatus, string> = {
  pending: "قيد المراجعة",
  confirmed: "مؤكَّد",
  rejected: "مرفوض",
};

export function groupRip(rip: string) {
  return rip.replace(/(\d{4})(?=\d)/g, "$1 ");
}
