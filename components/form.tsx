"use client";

import { createContext, startTransition, use, useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import type { FormState } from "@/lib/forms";
import { keepOnFailure } from "@/lib/keep-on-failure";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

const PendingContext = createContext(false);
const SavedContext = createContext(false);

/** A form bound to a server action that shows its error and keeps the user's
 *  input when validation fails or the connection drops. (A plain `<form action>`
 *  is reset by React 19 after every submit, which would wipe the form on a
 *  validation error.) `onSaved` runs after a save that stays on this page. */
export function ActionForm({
  action,
  className,
  children,
  onSaved,
}: {
  action: Action;
  className?: string;
  children: React.ReactNode;
  onSaved?: (form: HTMLFormElement) => void;
}) {
  const [state, dispatch, pending] = useActionState(keepOnFailure(action), undefined);
  const form = useRef<HTMLFormElement>(null);
  const errorBox = useRef<HTMLDivElement>(null);
  // The error is above the fields and the button below them: on a long form it would be off screen.
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (state?.error) errorBox.current?.scrollIntoView({ block: "nearest" });
    if (!state || state.error) return;
    // Saved, and still on this page: the button says so for a moment.
    setSaved(true);
    if (form.current) onSaved?.(form.current);
    const timer = setTimeout(() => setSaved(false), 2000);
    return () => clearTimeout(timer);
    // Once per save: a new onSaved on a later render isn't another save.
  }, [state]);
  return (
    <form
      ref={form}
      className={className}
      action={dispatch} // only for a submit before the page is ready; React holds on to it
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => dispatch(fd));
      }}
    >
      <PendingContext value={pending}>
        {state?.error && (
          <div ref={errorBox} className="col-span-full w-full scroll-my-20">
            <FormError error={state.error} />
          </div>
        )}
        <SavedContext value={saved}>{children}</SavedContext>
      </PendingContext>
      <span role="status" className="sr-only">
        {saved && "Saved"}
      </span>
    </form>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-ink">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-neutral-500">{hint}</span>}
    </label>
  );
}

export function SubmitButton({
  children,
  className = "btn-primary",
  pendingText = "Saving…",
  title,
}: {
  children: React.ReactNode;
  className?: string;
  pendingText?: string;
  title?: string;
}) {
  // Works inside <ActionForm> and inside a plain <form action>.
  const formPending = useFormStatus().pending;
  const pending = use(PendingContext) || formPending;
  const saved = use(SavedContext);
  return (
    <button type="submit" disabled={pending} title={title} className={className}>
      {pending ? pendingText : saved ? "Saved ✓" : children}
    </button>
  );
}

export function FormError({ error }: { error?: string }) {
  if (!error) return null;
  return <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{error}</p>;
}

/** One or more buttons that run a server action with nothing to fill in. If it
 *  fails, it says so here, and whatever is typed elsewhere on the page stays. */
export function ButtonForm({
  action,
  className,
  confirmMessage,
  children,
}: {
  action: () => Promise<void>;
  className?: string;
  /** Ask this first. */
  confirmMessage?: string;
  children: React.ReactNode;
}) {
  const [state, dispatch] = useActionState(keepOnFailure(() => action()), undefined);
  return (
    <form
      action={dispatch}
      className={className}
      onSubmit={(e) => {
        if (confirmMessage && !confirm(confirmMessage)) e.preventDefault();
      }}
    >
      {children}
      {state?.error && (
        <div className="mt-2 max-w-xs text-left">
          <FormError error={state.error} />
        </div>
      )}
    </form>
  );
}

/** A button that asks for confirmation before running a server action. */
export function ConfirmButton({
  action,
  message,
  children,
  className = "btn-danger",
}: {
  action: () => Promise<void>;
  message: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <ButtonForm action={action} confirmMessage={message}>
      <SubmitButton className={className} pendingText="Working…">
        {children}
      </SubmitButton>
    </ButtonForm>
  );
}
