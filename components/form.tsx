"use client";

import { Children, cloneElement, createContext, isValidElement, startTransition, use, useActionState, useEffect, useId, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import type { FormState } from "@/lib/forms";
import { keepOnFailure } from "@/lib/keep-on-failure";
import { Icon } from "./icons";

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
      {/* First, so that the last field or button isn't given space below it. */}
      <span role="status" className="sr-only">
        {saved && "Saved"}
      </span>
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
      {pending ? (
        <>
          <Icon name="spinner" className="inline size-4 animate-spin" /> {pendingText}
        </>
      ) : saved ? (
        <>
          Saved <Icon name="check" className="size-4" />
        </>
      ) : (
        children
      )}
    </button>
  );
}

export function FormError({ error }: { error?: React.ReactNode }) {
  if (!error) return null;
  return <div role="alert" className="notice notice-red">{error}</div>;
}

/** One or more buttons that run a server action with nothing to fill in. If it
 *  fails, it says so here, and whatever is typed elsewhere on the page stays. */
export function ButtonForm({
  action,
  className,
  confirmMessage,
  confirmLabel,
  children,
}: {
  action: () => Promise<void>;
  className?: string;
  /** Ask this first, and what the button that goes ahead says. */
  confirmMessage?: string;
  confirmLabel?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [state, dispatch, pending] = useActionState(keepOnFailure(() => action()), undefined);
  const form = useRef<HTMLFormElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const confirmed = useRef(false);
  return (
    <form
      ref={form}
      action={dispatch}
      className={className}
      onSubmit={(e) => {
        if (confirmMessage && !confirmed.current) {
          e.preventDefault();
          dialog.current?.showModal();
        }
        confirmed.current = false;
      }}
    >
      {children}
      {confirmMessage && (
        <ConfirmDialog
          ref={dialog}
          message={confirmMessage}
          label={confirmLabel}
          onConfirm={() => {
            confirmed.current = true;
            form.current?.requestSubmit();
          }}
        />
      )}
      {state?.error && !pending && (
        <div className="mt-2 max-w-xs text-left">
          <FormError error={state.error} />
        </div>
      )}
    </form>
  );
}

/** "Delete this photo?": Cancel, or go ahead. Esc or a click outside is Cancel. */
function ConfirmDialog({ ref, message, label, onConfirm }: { ref: React.RefObject<HTMLDialogElement | null>; message: string; label: React.ReactNode; onConfirm: () => void }) {
  const id = useId();
  const close = () => ref.current?.close();
  // The question, then what else to know.
  const end = message.indexOf("? ") + 1 || message.length;
  const detail = message.slice(end).trim();
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      aria-describedby={detail ? `${id}-detail` : undefined}
      onClick={(e) => e.target === e.currentTarget && close()}
      className="confirm m-auto w-full max-w-sm rounded-2xl bg-white text-left whitespace-normal text-ink shadow-xl max-sm:mb-0 max-sm:max-w-none max-sm:rounded-b-none"
    >
      <div className="p-6 max-sm:pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <h2 id={id} className="card-title break-words">
          {message.slice(0, end)}
        </h2>
        {detail && (
          <p id={`${id}-detail`} className="mt-2 text-sm text-neutral-600">
            {detail}
          </p>
        )}
        <div className="mt-6 flex justify-end gap-2 *:max-sm:flex-1">
          {/* First, so it has the focus: Enter by habit deletes nothing. */}
          <button type="button" onClick={close} className="btn-secondary">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              close();
              onConfirm();
            }}
            className="btn-delete"
          >
            {label}
          </button>
        </div>
      </div>
    </dialog>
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
    <ButtonForm action={action} confirmMessage={message} confirmLabel={children}>
      <SubmitButton className={className} pendingText="Working…">
        {children}
      </SubmitButton>
    </ButtonForm>
  );
}
