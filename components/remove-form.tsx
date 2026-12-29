"use client";

import { useEffect, useRef } from "react";
import { REMOVED_HOW, toDateInput, type FormState } from "@/lib/forms";
import { ActionForm, Field, SubmitButton } from "./form";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

/** Sold, scrapped…: take equipment out of service, and anything under it that goes too. */
export function RemoveForm({ action, below }: { action: Action; /** Equipment under it, still in service. */ below: { id: string; name: string }[] }) {
  const when = useRef<HTMLInputElement>(null);
  // The server's day is UTC, which is already tomorrow on a US evening.
  useEffect(() => {
    if (when.current) when.current.value = new Date().toLocaleDateString("en-CA");
  }, []);
  return (
    <ActionForm action={action} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="What happened to it? *">
          <select name="how" required defaultValue="" className="input">
            <option value="" disabled>
              Pick one…
            </option>
            {REMOVED_HOW.map((h) => (
              <option key={h}>{h}</option>
            ))}
          </select>
        </Field>
        <Field label="When? *">
          <input ref={when} name="removedAt" type="date" required defaultValue={toDateInput(new Date())} className="input" />
        </Field>
      </div>
      <Field label="Note" hint="Anything worth keeping, e.g. who bought it">
        <textarea name="note" rows={2} maxLength={1000} className="input" />
      </Field>
      {below.length > 0 && (
        <fieldset>
          <legend className="mb-1 text-sm font-medium text-ink">Remove these along with it?</legend>
          <p className="text-xs text-neutral-500">Untick anything you’re keeping.</p>
          {below.map((a) => (
            <label key={a.id} className="flex min-h-11 items-center gap-2 text-sm sm:min-h-8">
              <input type="checkbox" name="with" value={a.id} defaultChecked className="size-4" /> {a.name}
            </label>
          ))}
        </fieldset>
      )}
      <SubmitButton className="btn-danger" pendingText="Removing…">
        Remove equipment
      </SubmitButton>
    </ActionForm>
  );
}
