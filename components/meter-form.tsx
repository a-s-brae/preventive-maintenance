"use client";

import { useState } from "react";
import { formatNumber, type FormState } from "@/lib/forms";
import { ActionForm, Field, SubmitButton } from "./form";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

export function MeterForm({ action, meterUnit }: { action: Action; meterUnit: string }) {
  return (
    <ActionForm action={action} className="space-y-2" onSaved={(form) => form.reset()}>
      <Field label={`New reading (${meterUnit})`}>
        <input name="value" type="number" step="any" min={0} required className="input" />
      </Field>
      <SubmitButton className="btn-secondary">Record</SubmitButton>
    </ActionForm>
  );
}

/** Admins: the last reading was typed too high, so the real one is refused. */
export function CorrectMeterForm({ action, meterUnit, last }: { action: Action; meterUnit: string; last: number }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="link min-h-11 text-sm sm:min-h-6">
        Last reading wrong? Correct it
      </button>
    );
  }
  return (
    <ActionForm action={action} className="space-y-2" onSaved={() => setOpen(false)}>
      <Field
        label={`Right reading, instead of ${formatNumber(last)} (${meterUnit})`}
        hint="PM schedules counted from the wrong number are put right too, and PM work orders it opened that nobody has started are removed."
      >
        <input name="value" type="number" step="any" min={0} required autoFocus className="input" />
      </Field>
      <div className="flex gap-2">
        <SubmitButton>Correct reading</SubmitButton>
        <button type="button" onClick={() => setOpen(false)} className="btn-secondary">
          Cancel
        </button>
      </div>
    </ActionForm>
  );
}
