"use client";

import { useFormStatus } from "react-dom";
import type { ReactNode } from "react";

export type FormState = {
  error?: string;
  success?: string;
  fields?: Record<string, string>;
  values?: Record<string, string>;
} | null;

export function SubmitButton({ children, pendingText, className = "" }: {
  children: ReactNode;
  pendingText: string;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={`btn btn-primary ${className}`} disabled={pending} aria-busy={pending}>
      {pending ? pendingText : children}
    </button>
  );
}

export function Field({ label, name, type = "text", state, hint, idPrefix = "f", ...rest }: {
  label: string;
  name: string;
  type?: string;
  state: FormState;
  hint?: string;
  /** Use a different prefix when two forms with the same field names share a page. */
  idPrefix?: string;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  const error = state?.fields?.[name];
  const id = `${idPrefix}-${name}`;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      <input
        id={id}
        name={name}
        type={type}
        className="field"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined}
        defaultValue={state?.values?.[name]}
        {...rest}
      />
      {error ? (
        <p id={`${id}-err`} className="text-sm text-pen">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-sm text-ink-soft">{hint}</p>
      ) : null}
    </div>
  );
}

export function FormMessage({ state }: { state: FormState }) {
  if (state?.error) {
    return <p role="alert" className="rounded-xl bg-pen/10 px-4 py-3 text-sm text-pen">{state.error}</p>;
  }
  if (state?.success) {
    return <p role="status" className="rounded-xl bg-board/10 px-4 py-3 text-sm text-board-strong">{state.success}</p>;
  }
  return null;
}
