import { Video } from "lucide-react";
import { formatAlgiers } from "@/lib/time";
import { ConfirmButton } from "@/components/confirm-button";

export type LiveSession = {
  id: string;
  title: string;
  starts_at: string;
  duration_min: number;
  meeting_url: string;
};

// Sessions that have not ended yet, soonest first. "Live" opens 15 minutes early.
export function upcomingSessions(rows: LiveSession[], now = new Date()) {
  return rows
    .map((s) => {
      const start = new Date(s.starts_at).getTime();
      const end = start + s.duration_min * 60_000;
      return { ...s, end, live: now.getTime() >= start - 15 * 60_000 && now.getTime() <= end };
    })
    .filter((s) => s.end >= now.getTime())
    .sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime());
}

export function LiveSessionList({ sessions, emptyText, deleteAction, classId }: {
  sessions: LiveSession[];
  emptyText: string;
  /** Teacher only: a server action that deletes a session. */
  deleteAction?: (formData: FormData) => Promise<void>;
  classId?: string;
}) {
  const list = upcomingSessions(sessions);
  if (list.length === 0) return <p className="text-ink-soft">{emptyText}</p>;
  return (
    <ul className="space-y-2">
      {list.map((s) => (
        <li key={s.id} className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${s.live ? "border-marker/60 bg-marker/10" : "border-white/10 bg-black/20"}`}>
          <span className="min-w-0">
            <span className="flex items-center gap-2 font-medium">
              {s.live ? <span className="chip text-marker">الآن</span> : null}
              <span className="truncate">{s.title}</span>
            </span>
            <span className="block text-xs text-ink-soft">{formatAlgiers(s.starts_at)} · {s.duration_min} دقيقة</span>
          </span>
          <span className="flex flex-wrap items-center gap-2">
            {/* students go through /live/<id> so attendance is recorded; teachers open the link directly */}
            <a href={deleteAction ? s.meeting_url : `/live/${s.id}`} target="_blank" rel="noopener noreferrer" className={`btn ${s.live ? "btn-primary" : "btn-quiet"} py-1.5 text-sm`}>
              <Video aria-hidden className="h-4 w-4" /> ادخل الحصة
            </a>
            {deleteAction && classId ? (
              <form action={deleteAction}>
                <input type="hidden" name="sessionId" value={s.id} />
                <input type="hidden" name="classId" value={classId} />
                <ConfirmButton confirmText="نعم، احذفها" className="py-1.5 text-sm">حذف</ConfirmButton>
              </form>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Lower bound for the query: sessions that started within the last 6 hours may still be running. */
export function sessionsWindowStart(): string {
  return new Date(Date.now() - 6 * 3600_000).toISOString();
}
