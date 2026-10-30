"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Film, Pause, RotateCw } from "lucide-react";
import { cancelVideoUpload, finishVideoUpload, signVideoParts, startVideoUpload } from "./video-actions";

// Saved after every finished part so an interrupted upload can continue from
// where it stopped, even after closing the tab (the teacher re-picks the file).
type Saved = { videoId: string; name: string; size: number; modified: number; partSize: number; parts: number; done: Record<number, string> };
const storeKey = (lessonId: string) => `video-upload:${lessonId}`;
function load(lessonId: string): Saved | null {
  try {
    return JSON.parse(localStorage.getItem(storeKey(lessonId)) ?? "null");
  } catch {
    return null;
  }
}
function save(lessonId: string, s: Saved | null) {
  try {
    if (s) localStorage.setItem(storeKey(lessonId), JSON.stringify(s));
    else localStorage.removeItem(storeKey(lessonId));
  } catch {
    /* private mode: no resume, upload still works */
  }
}

function readDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.onloadedmetadata = () => { URL.revokeObjectURL(v.src); resolve(Math.round(v.duration) || 0); };
    v.onerror = () => resolve(0);
    v.src = URL.createObjectURL(file);
  });
}

// PUT one part with progress; resolves with the ETag R2 returns.
function putPart(url: string, blob: Blob, onProgress: (bytes: number) => void, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      const etag = xhr.getResponseHeader("ETag");
      if (xhr.status >= 200 && xhr.status < 300 && etag) resolve(etag);
      else reject(new Error(`part ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error("network"));
    signal.addEventListener("abort", () => { xhr.abort(); reject(new Error("aborted")); });
    xhr.send(blob);
  });
}

const gb = (n: number) => (n / 1024 ** 3).toLocaleString("ar-DZ", { maximumFractionDigits: 2 });
const hours = (s: number) => (s / 3600).toLocaleString("ar-DZ", { maximumFractionDigits: 1 });

export function VideoUploader({ lessonId, usedSeconds, limitSeconds, paying }: { lessonId: string; usedSeconds: number; limitSeconds: number; paying: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState<Saved | null>(null);
  const [title, setTitle] = useState("");
  const [state, setState] = useState<{ phase: "idle" | "uploading" | "paused" | "done"; sent: number; total: number; error?: string }>({ phase: "idle", sent: 0, total: 0 });
  const abort = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);

  // localStorage only exists in the browser: read it after mount (the server render has no saved upload).
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setPending(load(lessonId)), [lessonId]);
  useEffect(() => {
    if (state.phase !== "uploading") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault(); // "leave page?" while uploading
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state.phase]);

  async function upload(file: File) {
    const resumeFrom = pending && pending.name === file.name && pending.size === file.size && pending.modified === file.lastModified ? pending : null;
    let s: Saved;
    if (resumeFrom) {
      s = resumeFrom;
    } else {
      if (pending) await cancelVideoUpload({ videoId: pending.videoId }); // a different file: drop the old attempt
      const duration = await readDuration(file);
      const started = await startVideoUpload({ lessonId, title: title || file.name.replace(/\.[^.]+$/, ""), size: file.size, type: file.type, duration });
      if (!started.ok) {
        setState({ phase: "idle", sent: 0, total: 0, error: started.error });
        return;
      }
      s = { videoId: started.videoId, name: file.name, size: file.size, modified: file.lastModified, partSize: started.partSize, parts: started.parts, done: {} };
      save(lessonId, s);
      setPending(s);
    }

    const ctrl = new AbortController();
    abort.current = ctrl;
    const inFlight = new Map<number, number>();
    const doneBytes = () => Object.keys(s.done).reduce((t, n) => t + Math.min(s.partSize, file.size - (Number(n) - 1) * s.partSize), 0);
    const report = () => setState({ phase: "uploading", sent: doneBytes() + [...inFlight.values()].reduce((a, b) => a + b, 0), total: file.size });
    report();

    const todo = Array.from({ length: s.parts }, (_, i) => i + 1).filter((n) => !s.done[n]);
    try {
      while (todo.length) {
        const batch = todo.splice(0, 12);
        const signed = await signVideoParts({ videoId: s.videoId, parts: batch });
        if ("error" in signed) throw new Error(signed.error);
        // 3 parts at a time
        const queue = [...batch];
        await Promise.all(
          Array.from({ length: 3 }, async () => {
            while (queue.length) {
              const n = queue.shift()!;
              const blob = file.slice((n - 1) * s.partSize, Math.min(n * s.partSize, file.size));
              for (let attempt = 1; ; attempt++) {
                try {
                  const etag = await putPart(signed.urls[n], blob, (b) => { inFlight.set(n, b); report(); }, ctrl.signal);
                  inFlight.delete(n);
                  s.done[n] = etag;
                  save(lessonId, s);
                  report();
                  break;
                } catch (e) {
                  inFlight.delete(n);
                  if (ctrl.signal.aborted || attempt >= 4) throw e;
                  await new Promise((r) => setTimeout(r, 1500 * attempt));
                }
              }
            }
          }),
        );
      }
      const parts = Object.entries(s.done).map(([n, etag]) => ({ n: Number(n), etag }));
      const finished = await finishVideoUpload({ videoId: s.videoId, parts });
      if ("error" in finished) throw new Error(finished.error);
      save(lessonId, null);
      setPending(null);
      setTitle("");
      setState({ phase: "done", sent: file.size, total: file.size });
      router.refresh();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      setState((st) => ({
        ...st,
        phase: "paused",
        error: ctrl.signal.aborted
          ? "أوقفت الرفع. اختر نفس الملف لاحقًا لتكمل من حيث توقفت."
          : /[؀-ۿ]/.test(msg) ? msg : "انقطع الاتصال. اختر نفس الملف مرة أخرى لتكمل من حيث توقف الرفع.",
      }));
    } finally {
      abort.current = null;
      if (input.current) input.current.value = "";
    }
  }

  const pct = state.total ? Math.floor((state.sent / state.total) * 100) : 0;
  const busy = state.phase === "uploading";
  const left = Math.max(0, limitSeconds - usedSeconds);

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <div className="h-2 overflow-hidden rounded-full bg-white/10" aria-hidden>
          <div className="h-full bg-marker" style={{ width: `${Math.min(100, (usedSeconds / limitSeconds) * 100)}%` }} />
        </div>
        <p className="text-xs text-ink-soft">استعملت {hours(usedSeconds)} من {hours(limitSeconds)} ساعة · بقي {hours(left)} ساعة</p>
        {!paying ? (
          <p className="text-xs text-ink-soft">رصيدك الحالي تجريبي، ويرتفع تلقائيًا إلى 100 ساعة بعد أول دفعة مؤكَّدة من طلابك.</p>
        ) : null}
      </div>

      {pending && !busy ? (
        <div className="rounded-2xl border border-marker/40 bg-marker/10 p-3 text-sm">
          رفع غير مكتمل: <b>{pending.name}</b> ({Object.keys(pending.done).length} من {pending.parts} أجزاء). اختر نفس الملف لتكمل، أو{" "}
          <button type="button" className="underline" onClick={async () => { await cancelVideoUpload({ videoId: pending.videoId }); save(lessonId, null); setPending(null); setState({ phase: "idle", sent: 0, total: 0 }); }}>
            ألغِه
          </button>.
        </div>
      ) : null}

      {state.error ? <p role="alert" className="rounded-xl bg-pen/10 px-4 py-3 text-sm text-pen">{state.error}</p> : null}
      {state.phase === "done" ? <p role="status" className="rounded-xl bg-board/10 px-4 py-3 text-sm text-board-strong">رُفع الفيديو. يراه طلاب القسم المشتركون إذا كان الدرس منشورًا.</p> : null}

      {busy ? (
        <div className="space-y-2">
          <div className="h-3 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="تقدّم الرفع">
            <div className="h-full bg-board transition-[width]" style={{ width: `${pct}%` }} />
          </div>
          <div className="flex items-center justify-between text-sm text-ink-soft">
            <span dir="ltr">{pct}% · {gb(state.sent)} / {gb(state.total)} GB</span>
            <button type="button" className="btn btn-quiet py-1 text-sm" onClick={() => abort.current?.abort()}>
              <Pause aria-hidden className="h-4 w-4" /> أوقف مؤقتًا
            </button>
          </div>
          <p className="text-xs text-ink-soft">لا تغلق الصفحة. إذا انقطع الإنترنت، يكمل الرفع من حيث توقف.</p>
        </div>
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          {!pending ? (
            <div className="min-w-56 flex-1 space-y-1.5">
              <label htmlFor="video-title" className="block text-sm font-medium">عنوان الفيديو (اختياري)</label>
              <input id="video-title" className="field" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="مثال: شرح التمرين 3" />
            </div>
          ) : null}
          <label className="btn btn-primary cursor-pointer">
            {pending ? <RotateCw aria-hidden className="h-4 w-4" /> : <Film aria-hidden className="h-4 w-4" />}
            {pending ? "اختر الملف لتكمل" : "ارفع فيديو"}
            <input ref={input} type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.m4v,.mov,.webm" className="sr-only"
              aria-label="ملف الفيديو" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
          </label>
        </div>
      )}
      <p className="text-xs text-ink-soft">MP4 مستحسن · حتى 6 جيغابايت و6 ساعات للملف · 720p تكفي لدروس السبورة وتُرفع أسرع.</p>
    </div>
  );
}
