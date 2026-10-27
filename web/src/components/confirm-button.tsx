"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";

// A submit button that asks for confirmation before destructive actions.
// Uses an inline second step instead of a browser dialog.

export function ConfirmButton({ children, confirmText, className = "" }: {
  children: React.ReactNode;
  confirmText: string;
  className?: string;
}) {
  const [armed, setArmed] = useState(false);
  const { pending } = useFormStatus();
  if (!armed) {
    return (
      <button type="button" className={`btn btn-quiet ${className}`} onClick={() => setArmed(true)}>
        {children}
      </button>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="submit" className={`btn bg-pen text-[#1b0f0d] ${className}`} disabled={pending}>
        {pending ? "جارٍ التنفيذ…" : confirmText}
      </button>
      <button type="button" className="btn btn-quiet" onClick={() => setArmed(false)}>إلغاء</button>
    </span>
  );
}
