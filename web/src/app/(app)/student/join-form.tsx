"use client";

import { useActionState, useEffect, useRef } from "react";
import { joinClass } from "./actions";
import { FormMessage, SubmitButton, type FormState } from "@/components/form";

export function JoinForm() {
  const [state, action] = useActionState(joinClass, null as FormState);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.success) ref.current?.reset();
  }, [state]);
  const error = state?.fields?.code;
  return (
    <form ref={ref} action={action} className="space-y-3" noValidate>
      <FormMessage state={state} />
      <label htmlFor="join-code" className="block text-sm font-medium">كود القسم من أستاذك</label>
      <div className="flex flex-wrap gap-3">
        <input
          id="join-code"
          name="code"
          dir="ltr"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={12}
          placeholder="ABCD-EFGH"
          defaultValue={state?.values?.code}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "join-code-err" : undefined}
          className="ticket field w-56 text-center text-xl font-bold uppercase"
        />
        <SubmitButton pendingText="جارٍ الانضمام…">انضم</SubmitButton>
      </div>
      {error ? <p id="join-code-err" className="text-sm text-pen">{error}</p> : null}
    </form>
  );
}
