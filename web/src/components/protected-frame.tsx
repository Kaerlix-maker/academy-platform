"use client";

import { useEffect, useRef, useState } from "react";
import { Maximize, Minimize } from "lucide-react";

// Wraps a video (our own player or a YouTube embed) with a moving watermark that
// carries the student's name and code. If a recording leaks, the code identifies
// who recorded it. Fullscreen enlarges the whole frame (video + watermark): the
// browser's own fullscreen and picture-in-picture would hide the watermark, so the
// players inside disable them.

export type Watermark = { name: string; code: string };

const SPOTS = [
  [16, 22], [62, 12], [30, 38], [70, 46], [12, 66], [50, 72], [38, 18], [6, 40], [58, 30], [24, 80],
] as const;

export function ProtectedFrame({ watermark, children }: { watermark: Watermark | null; children: React.ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState(0);
  const [full, setFull] = useState<"none" | "native" | "css">("none");

  // move to a new spot every 7 seconds (random order, never the same twice in a row)
  useEffect(() => {
    if (!watermark) return;
    const id = setInterval(() => setSpot((s) => (s + 1 + Math.floor(Math.random() * (SPOTS.length - 1))) % SPOTS.length), 7000);
    return () => clearInterval(id);
  }, [watermark]);

  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement && full === "native") setFull("none"); };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [full]);

  async function toggle() {
    if (full === "native") return void document.exitFullscreen().catch(() => {});
    if (full === "css") return setFull("none");
    try {
      await frame.current!.requestFullscreen();
      setFull("native");
      await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> })?.lock?.("landscape").catch(() => {});
    } catch {
      setFull("css"); // iPhone: no element fullscreen, fill the screen with CSS instead
    }
  }

  const [x, y] = SPOTS[spot];
  return (
    <div
      ref={frame}
      className={`relative overflow-hidden bg-black ${full === "css" ? "fixed inset-0 z-50" : "aspect-video rounded-2xl"} ${full === "native" ? "h-full w-full" : ""}`}
    >
      {children}
      {watermark ? (
        <>
          <div
            aria-hidden
            data-testid="watermark"
            className="pointer-events-none absolute z-10 select-none whitespace-nowrap rounded-md bg-black/25 px-2 py-1 text-[11px] font-medium text-white/60 transition-[top,left] duration-1000 sm:text-sm"
            style={{ top: `${y}%`, left: `${x}%`, textShadow: "0 1px 2px rgba(0,0,0,.6)" }}
          >
            <bdi>{watermark.name}</bdi> · <bdi>{watermark.code}</bdi>
          </div>
          {/* a faint fixed copy, so cropping the moving one is not enough */}
          <div aria-hidden className="pointer-events-none absolute bottom-12 end-3 z-10 select-none text-[10px] text-white/30">
            {watermark.code}
          </div>
        </>
      ) : null}
      <button
        type="button"
        onClick={toggle}
        aria-label={full === "none" ? "ملء الشاشة" : "خروج من ملء الشاشة"}
        className="absolute end-2 top-2 z-20 grid h-9 w-9 place-items-center rounded-full bg-black/50 text-white hover:bg-black/70"
      >
        {full === "none" ? <Maximize aria-hidden className="h-4 w-4" /> : <Minimize aria-hidden className="h-4 w-4" />}
      </button>
    </div>
  );
}
