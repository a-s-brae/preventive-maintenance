"use client";

import { Children, cloneElement, createContext, isValidElement, startTransition, use, useActionState, useEffect, useId, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import type { FormState } from "@/lib/forms";
import { keepOnFailure } from "@/lib/keep-on-failure";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

const PendingContext = createContext(false);
const SavedContext = createContext(false);
/** What the server said was wrong, for the field it's about to show. */
const ErrorContext = createContext<FormState>(undefined);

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
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (state?.error) {
      // To the field that's wrong. Otherwise to the message above the fields, off screen on a long form.
      const field = form.current?.querySelector<HTMLElement>("[data-field-error]");
      (field ?? errorBox.current)?.scrollIntoView({ block: field ? "center" : "nearest" });
      field?.focus({ preventScroll: true });
    }
    if (!state || state.error) return setSaved(false);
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
      className={`group/form ${className ?? ""}`}
      action={dispatch} // only for a submit before the page is ready; React holds on to it
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => dispatch(fd));
      }}
    >
      <PendingContext value={pending}>
        {/* Gone while saving, so that the same error twice is read out twice. */}
        {state?.error && !pending && (
          // Not shown when a <Field> below shows it.
          <div ref={errorBox} className="col-span-full w-full scroll-my-20 group-has-[[data-field-error]]/form:hidden">
            <FormError error={state.error} />
          </div>
        )}
        <ErrorContext value={state?.error && !pending ? state : undefined}>
          <SavedContext value={saved}>{children}</SavedContext>
        </ErrorContext>
      </PendingContext>
      <span role="status" className="sr-only">
        {saved && "Saved"}
      </span>
    </form>
  );
}

/** A labelled input. Inside <ActionForm>, an error about the input's `name` shows under it. */
export function Field({ label, hint, className, children }: { label: string; hint?: string; className?: string; children: React.ReactNode }) {
  const problem = use(ErrorContext);
  const id = useId();
  let error: string | undefined;
  const inputs = Children.map(children, (child) => {
    if (!problem?.field || !isValidElement<Record<string, unknown>>(child) || child.props.name !== problem.field) return child;
    error = problem.error;
    return cloneElement(child, { "aria-invalid": true, "aria-describedby": id, "data-field-error": "" });
  });
  return (
    <div className={className}>
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-ink">{label}</span>
        {inputs}
        {hint && <span className="mt-1 block text-xs text-neutral-500">{hint}</span>}
      </label>
      {error && (
        <p id={id} role="alert" className="mt-1 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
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

export function FormError({ error }: { error?: React.ReactNode }) {
  if (!error) return null;
  return <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{error}</div>;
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
  const [state, dispatch, pending] = useActionState(keepOnFailure(() => action()), undefined);
  return (
    <form
      action={dispatch}
      className={className}
      onSubmit={(e) => {
        if (confirmMessage && !confirm(confirmMessage)) e.preventDefault();
      }}
    >
      {children}
      {state?.error && !pending && (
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
