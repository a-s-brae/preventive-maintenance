"use client";

import type { Role } from "@prisma/client";
import type { FormState } from "@/lib/forms";
import { ROLE_LABEL } from "@/lib/permissions";
import { ActionForm, Field, SubmitButton } from "./form";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

/** People page, inside each person: their name, role and settings. */
export function PersonForm({ action, person }: { action: Action; person: { name: string | null; role: Role; active: boolean; emailDigest: boolean } }) {
  return (
    <ActionForm action={action} className="grid gap-3 sm:grid-cols-2">
      <Field label="Name">
        <input name="name" defaultValue={person.name ?? ""} autoComplete="off" className="input" />
      </Field>
      <Field label="Role">
        <select name="role" defaultValue={person.role} className="input">
          {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </select>
      </Field>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 sm:col-span-2">
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={person.active} className="size-4" /> Active
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="emailDigest" defaultChecked={person.emailDigest} className="size-4" /> Daily email
        </label>
        <SubmitButton className="btn-secondary">Save</SubmitButton>
      </div>
    </ActionForm>
  );
}
