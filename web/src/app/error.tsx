"use client";

import { useEffect } from "react";
import { RotateCw } from "lucide-react";
import { reportError } from "@/lib/monitoring";

// Shown when a page fails to render. Arabic, on-brand, with a retry.
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    void reportError(error, { runtime: "browser", path: location.pathname, digest: error.digest });
  }, [error]);
  return (
    <main className="mx-auto grid min-h-dvh max-w-md place-items-center px-4">
      <section className="glass space-y-4 rounded-3xl p-8 text-center">
        <h1 className="text-xl font-semibold">تعذّر تحميل الصفحة</h1>
        <p className="text-ink-soft">حدث خلل مؤقت وسُجّل عندنا تلقائيًا. أعد المحاولة.</p>
        <button type="button" className="btn btn-primary" onClick={() => (reset(), location.reload())}>
          <RotateCw aria-hidden className="h-4 w-4" /> أعد المحاولة
        </button>
      </section>
    </main>
  );
}
