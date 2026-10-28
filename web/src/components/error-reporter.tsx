"use client";

import { useEffect } from "react";
import { reportError } from "@/lib/monitoring";

// Reports uncaught browser errors (scripts, promises) to monitoring.
export function ErrorReporter() {
  useEffect(() => {
    const onError = (e: ErrorEvent) => void reportError(e.error ?? e.message, { runtime: "browser", path: location.pathname });
    const onRejection = (e: PromiseRejectionEvent) => void reportError(e.reason, { runtime: "browser", path: location.pathname });
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
