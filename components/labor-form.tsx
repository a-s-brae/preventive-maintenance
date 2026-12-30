"use client";

import { useState } from "react";
import { toDateInput, type FormState } from "@/lib/forms";
import { ActionForm, Field, SubmitButton } from "./form";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

/** Log time after the fact. Collapsed behind a link until needed. */
export function AddLaborForm({ action }: { action: Action }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-sm text-accent-700 hover:underline max-md:min-h-11 pointer-coarse:min-h-11">
        + Add time
      </button>
    );
  }
  return (
    <ActionForm action={action} className="flex flex-wrap items-end gap-2" onSaved={() => setOpen(false)}>
      <Field label="Hours">
        <input name="hours" type="number" min="0" max="24" className="input w-20" />
      </Field>
      <Field label="Minutes">
        <input name="minutes" type="number" min="0" max="59" className="input w-20" />
      </Field>
      <Field label="Date">
        <input name="date" type="date" required defaultValue={toDateInput(new Date())} className="input" />
      </Field>
      <Field label="Note" className="min-w-40 flex-1">
        <input name="note" placeholder="Optional" className="input" />
      </Field>
      <SubmitButton className="btn-secondary">Log time</SubmitButton>
    </ActionForm>
  );
}
