export type LessonVideo = { id: string; title: string; duration_seconds: number; size_bytes: number; status: "uploading" | "ready" };

export const formatDuration = (s: number) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
};

import { ProtectedFrame, type Watermark } from "./protected-frame";

// /video/<id> checks access and redirects to a short-lived signed link.
// Native fullscreen / picture-in-picture are off: they would hide the watermark
// (ProtectedFrame has its own fullscreen that keeps it).
export function VideoPlayer({ video, watermark = null }: { video: LessonVideo; watermark?: Watermark | null }) {
  return (
    <figure className="space-y-2">
      <ProtectedFrame watermark={watermark}>
        <video
          src={`/video/${video.id}`}
          controls
          controlsList="nodownload nofullscreen noremoteplayback"
          disablePictureInPicture
          preload="metadata"
          playsInline
          className="h-full w-full"
        />
      </ProtectedFrame>
      <figcaption className="flex justify-between text-sm">
        <span className="font-medium">{video.title}</span>
        <span dir="ltr" className="text-ink-soft">{formatDuration(video.duration_seconds)}</span>
      </figcaption>
    </figure>
  );
}
