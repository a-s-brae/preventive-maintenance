"use client";

import { useState } from "react";
import type { Role } from "@prisma/client";
import { PASSWORD_MIN_LENGTH, type FormState } from "@/lib/forms";
import { ROLE_LABEL } from "@/lib/permissions";
import { ActionForm, Field, SubmitButton } from "./form";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

const passwordHint = `At least ${PASSWORD_MIN_LENGTH} characters. A few words together is easy to remember.`;

/** People page: add someone, by emailed invite (where email is set up) or with a starting password. */
export function AddPersonForm({ action, canInvite }: { action: Action; canInvite: boolean }) {
  const [invite, setInvite] = useState(canInvite);
  return (
    <ActionForm action={action} className="grid gap-3 sm:grid-cols-2">
      <Field label="Work email">
        <input name="email" type="email" required autoComplete="off" className="input" />
      </Field>
      <Field label="Name">
        <input name="name" autoComplete="off" className="input" />
      </Field>
      <Field label="Role">
        <select name="role" defaultValue="REQUESTER" className="input">
          {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </select>
      </Field>
      {canInvite && (
        <fieldset className="text-sm">
          <legend className="mb-1.5 font-medium text-ink">How they get in</legend>
          <label className="flex min-h-11 items-center gap-2">
            <input type="radio" name="how" value="invite" checked={invite} onChange={() => setInvite(true)} className="size-4" /> Email an invite; they choose a password
          </label>
          <label className="flex min-h-11 items-center gap-2">
            <input type="radio" name="how" value="password" checked={!invite} onChange={() => setInvite(false)} className="size-4" /> Set a starting password
          </label>
        </fieldset>
      )}
      {!invite && (
        <Field label="Starting password" hint={`${passwordHint} Give it to them; they can change it on their Account page.`}>
          <input name="password" type="text" required minLength={PASSWORD_MIN_LENGTH} autoComplete="new-password" className="input" />
        </Field>
      )}
      <div className="sm:col-span-2">
        <SubmitButton pendingText={invite ? "Sending…" : undefined}>{invite ? "Add and send invite" : "Add person"}</SubmitButton>
      </div>
    </ActionForm>
  );
}

/** People page, inside someone with no password yet: email them an invite. */
export function InviteForm({ action, status }: { action: Action; status: string | null }) {
  return (
    <ActionForm action={action} className="flex flex-wrap items-center gap-3">
      <SubmitButton className="btn-secondary" pendingText="Sending…">
        {status ? "Send a new invite" : "Email an invite"}
      </SubmitButton>
      <p className="text-xs text-neutral-600">{status ?? "They get a link to choose their own password."}</p>
    </ActionForm>
  );
}

/** Invite page: choose a first password. */
export function AcceptInviteForm({ action, email }: { action: Action; email: string }) {
  return (
    <ActionForm action={action} className="space-y-4">
      {/* Read-only, so the browser saves the password under the right name. */}
      <Field label="Work email">
        <input type="email" value={email} readOnly autoComplete="username" className="input bg-neutral-50 text-neutral-600" />
      </Field>
      <Field label="Password" hint={passwordHint}>
        <input name="password" type="password" required minLength={PASSWORD_MIN_LENGTH} autoComplete="new-password" className="input" />
      </Field>
      <Field label="Password again">
        <input name="confirm" type="password" required minLength={PASSWORD_MIN_LENGTH} autoComplete="new-password" className="input" />
      </Field>
      <SubmitButton className="btn-primary w-full">Set password and sign in</SubmitButton>
    </ActionForm>
  );
}

/** People page, inside each person: set or reset their password. */
export function SetPasswordForm({ action, hasPassword }: { action: Action; hasPassword: boolean }) {
  return (
    <ActionForm action={action} className="flex flex-wrap items-end gap-3">
      <div className="w-full sm:w-72">
        <Field label={hasPassword ? "New password" : "Starting password"}>
          <input name="password" type="text" required minLength={PASSWORD_MIN_LENGTH} autoComplete="new-password" className="input" />
        </Field>
      </div>
      <SubmitButton className="btn-secondary">{hasPassword ? "Reset password" : "Set password"}</SubmitButton>
      <p className="w-full text-xs text-neutral-500">{passwordHint}</p>
    </ActionForm>
  );
}

/** Account page: change your own password. */
export function ChangePasswordForm({ action, hasPassword }: { action: Action; hasPassword: boolean }) {
  return (
    <ActionForm action={action} className="max-w-sm space-y-4">
      {hasPassword && (
        <Field label="Current password">
          <input name="current" type="password" required autoComplete="current-password" className="input" />
        </Field>
      )}
      <Field label="New password" hint={passwordHint}>
        <input name="password" type="password" required minLength={PASSWORD_MIN_LENGTH} autoComplete="new-password" className="input" />
      </Field>
      <Field label="New password again">
        <input name="confirm" type="password" required minLength={PASSWORD_MIN_LENGTH} autoComplete="new-password" className="input" />
      </Field>
      <SubmitButton>{hasPassword ? "Change password" : "Set password"}</SubmitButton>
    </ActionForm>
  );
}
