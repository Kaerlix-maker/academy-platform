"use client";

import { useEffect } from "react";
import { reportError } from "@/lib/monitoring";

// Last-resort boundary (the root layout itself failed): plain HTML, no app styles.
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    void reportError(error, { runtime: "browser", path: location.pathname, digest: error.digest });
  }, [error]);
  return (
    <html lang="ar" dir="rtl">
      <body style={{ background: "#0b0e11", color: "#eef0ff", fontFamily: "Tahoma, Arial, sans-serif", textAlign: "center", padding: "4rem 1rem" }}>
        <h1>تعذّر تحميل المنصة</h1>
        <p>حدث خلل مؤقت وسُجّل عندنا تلقائيًا.</p>
        <button type="button" onClick={() => location.reload()} style={{ padding: "0.6rem 1.4rem", borderRadius: 999 }}>أعد المحاولة</button>
      </body>
    </html>
  );
}
