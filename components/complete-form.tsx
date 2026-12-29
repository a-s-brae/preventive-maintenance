"use client";

import { unstable_isUnrecognizedActionError, unstable_rethrow } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { describeLimits, limitStatus, parseAnswer, type ChecklistItem, type ChecklistResult } from "@/lib/checklist";
import { formatNumber, toDateInput, type FormState } from "@/lib/forms";
import { UPDATED } from "@/lib/keep-on-failure";
import { SaveQueue, type SaveState } from "@/lib/save-queue";
import { ActionForm, Field, SubmitButton } from "./form";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;
type SaveAnswer = (index: number, raw: string, note: string) => Promise<{ error?: string }>;
type Draft = Pick<ChecklistResult, "value" | "note"> | undefined;
type Answer = { raw: string; note: string };

/** How long to wait after typing stops before saving a number, text or note. */
const TYPING_DELAY_MS = 700;

export function CompleteForm({
  action,
  saveAnswer,
  checklist,
  drafts,
  meterUnit,
  currentMeter,
  meterRequired,
  assetDown = false,
  canFollowUp,
}: {
  action: Action;
  saveAnswer: SaveAnswer;
  checklist: ChecklistItem[];
  drafts: Draft[];
  meterUnit: string | null;
  currentMeter: number | null;
  meterRequired: boolean;
  /** The asset has open downtime: offer to mark it back up. */
  assetDown?: boolean;
  /** Off for removed equipment: nothing left to repair. */
  canFollowUp: boolean;
}) {
  const [saveState, setSaveState] = useState<SaveState>({ kind: "idle" });
  const [queue] = useState(
    () =>
      new SaveQueue<Answer>(async (index, { raw, note }) => {
        try {
          return await saveAnswer(index, raw, note);
        } catch (e) {
          // A new version is live: trying again from this page can't work.
          if (unstable_isUnrecognizedActionError(e)) return { error: UPDATED };
          try {
            unstable_rethrow(e);
          } catch {
            // Signed out: already on the way to the sign-in page. Sending it again from there would lose the way back.
            return { error: "Sign in again, then answer it again." };
          }
          throw e; // the queue keeps it and tries again
        }
      }, setSaveState),
  );
  const notes = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    queue.start();
    const retry = () => void queue.flush();
    // Closing the tab or reloading would lose answers that aren't saved, and the
    // fields below the checklist, which only go with Mark complete: ask first.
    const typed = () =>
      ["performedAt", "meterReading", "notes"].some((name) => {
        const field = notes.current?.form?.elements.namedItem(name);
        return (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && field.value !== field.defaultValue;
      });
    const warn = (e: BeforeUnloadEvent) => {
      if (queue.unsaved || typed()) e.preventDefault();
    };
    window.addEventListener("online", retry);
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("online", retry);
      window.removeEventListener("beforeunload", warn);
      queue.stop();
    };
  }, [queue]);
  const notSaved = saveState.kind === "error" ? new Set([...saveState.lost, ...saveState.refused.map(([i]) => i)]) : null;
  // Items currently answered Fail or out of limits, by index.
  const [flagged, setFlagged] = useState<ReadonlySet<number>>(() => new Set());
  const onFlag = useCallback(
    (index: number, isFlagged: boolean) =>
      setFlagged((prev) => {
        if (prev.has(index) === isFlagged) return prev;
        const next = new Set(prev);
        if (isFlagged) next.add(index);
        else next.delete(index);
        return next;
      }),
    [],
  );

  return (
    <ActionForm action={action} className="space-y-5">
      {checklist.length > 0 && (
        <fieldset className="rounded-xl border border-neutral-200 bg-white">
          <legend className="ml-3 px-1 text-sm font-medium">Checklist</legend>
          <div className="px-4 pt-1 pb-1 text-xs" aria-live="polite">
            <SaveIndicator state={saveState} checklist={checklist} onRetry={() => void queue.flush()} />
          </div>
          <ul className="divide-y divide-neutral-100">
            {checklist.map((item, i) => (
              <ChecklistRow key={i} item={item} index={i} draft={drafts[i]} queue={queue} notSaved={!!notSaved?.has(i)} onFlag={onFlag} />
            ))}
          </ul>
        </fieldset>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Date done">
          <input name="performedAt" type="date" required defaultValue={toDateInput(new Date())} className="input" />
        </Field>
        {meterUnit && (
          <Field
            label={`Meter reading (${meterUnit})${meterRequired ? " *" : ""}`}
            hint={currentMeter != null ? `Last reading: ${formatNumber(currentMeter)}` : undefined}
          >
            <input name="meterReading" type="number" step="any" min={0} required={meterRequired} className="input" />
          </Field>
        )}
      </div>
      <Field label="Notes">
        <textarea ref={notes} name="notes" rows={4} className="input" placeholder="What was done, parts used, issues found…" />
      </Field>
      {canFollowUp && flagged.size > 0 && (
        <label className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-900 ring-1 ring-red-200">
          <input type="checkbox" name="followUp" defaultChecked className="mt-0.5 size-4" />
          <span>
            Create a follow-up repair work order for the {flagged.size === 1 ? "problem" : `${flagged.size} problems`} found
            <span className="block text-xs text-red-800">Failed checks and readings outside their limits are listed in it.</span>
          </span>
        </label>
      )}
      {assetDown && (
        <label className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900 ring-1 ring-emerald-200">
          <input type="checkbox" name="assetUp" defaultChecked className="size-4" />
          The asset is back up and running (ends the downtime)
        </label>
      )}
      <SubmitButton>Mark complete</SubmitButton>
    </ActionForm>
  );
}

function SaveIndicator({ state, checklist, onRetry }: { state: SaveState; checklist: ChecklistItem[]; onRetry: () => void }) {
  switch (state.kind) {
    case "idle":
      return <span className="text-neutral-500">Answers save as you go.</span>;
    case "saving":
      return <span className="text-neutral-500">Saving…</span>;
    case "saved":
      return <span className="text-emerald-700">✓ All answers saved</span>;
    case "error":
      return (
        <div className="space-y-1 pb-1 font-medium text-red-700">
          {state.lost.length > 0 && (
            <p>
              {state.lost.length === 1 ? "1 answer isn't" : `${state.lost.length} answers aren't`} saved yet. Keep this page open: it keeps trying. If
              this stays, check your connection or tell an admin.{" "}
              <button type="button" onClick={onRetry} className="min-h-11 px-1 underline sm:min-h-6">
                Try now
              </button>
            </p>
          )}
          {state.refused.map(([i, message]) => (
            <p key={i}>
              “{checklist[i]?.label}” wasn&apos;t saved: {message}
            </p>
          ))}
        </div>
      );
  }
}

/** The raw form value for an answer: what the input itself would submit. */
function toRaw(item: ChecklistItem, value: ChecklistResult["value"] | undefined): string {
  if (value == null) return "";
  if (item.type === "CHECK") return value === true ? "on" : "";
  return String(value);
}

function ChecklistRow({
  item,
  index,
  draft,
  queue,
  notSaved,
  onFlag,
}: {
  item: ChecklistItem;
  index: number;
  draft: Draft;
  queue: SaveQueue<Answer>;
  notSaved: boolean;
  onFlag: (index: number, flagged: boolean) => void;
}) {
  const [raw, setRaw] = useState(() => toRaw(item, draft?.value));
  const answer = parseAnswer(item, raw);
  const outOfLimits = "value" in answer ? limitStatus(item, answer.value) : null;
  const flagged = raw === "FAIL" || !!outOfLimits;
  useEffect(() => onFlag(index, flagged), [index, flagged, onFlag]);
  const [note, setNote] = useState(draft?.note ?? "");
  const [showNote, setShowNote] = useState(!!draft?.note);
  const flush = () => void queue.flush();

  const change = (next: Partial<Answer>, delayed: boolean) => {
    if (next.raw !== undefined) setRaw(next.raw);
    if (next.note !== undefined) setNote(next.note);
    queue.change(index, { raw, note, ...next }, delayed ? TYPING_DELAY_MS : 0);
  };

  const name = `check-${index}`;

  return (
    <li className="px-4 py-2.5 text-sm">
      <div className={`flex justify-between gap-3 ${item.type === "PASS_FAIL" ? "flex-wrap items-center sm:flex-nowrap" : "items-center"}`}>
        {item.type === "CHECK" && (
          <label className="flex min-h-11 min-w-0 flex-1 items-center gap-3 sm:min-h-0 sm:gap-2">
            <input
              type="checkbox"
              name={name}
              checked={raw === "on"}
              onChange={(e) => change({ raw: e.target.checked ? "on" : "" }, false)}
              className="size-5 shrink-0 sm:size-4"
            />
            {item.label}
          </label>
        )}
        {item.type === "PASS_FAIL" && (
          <>
            <span className="w-full min-w-0 sm:w-auto sm:flex-1">{item.label}</span>
            <span className="flex shrink-0 gap-2" role="radiogroup" aria-label={item.label}>
              {(["PASS", "FAIL", "NA"] as const).map((v) => (
                <label key={v} className="relative cursor-pointer">
                  <input type="radio" name={name} value={v} required checked={raw === v} onChange={() => change({ raw: v }, false)} className="peer sr-only" />
                  <span
                    className={`inline-flex min-h-11 min-w-14 items-center justify-center rounded-lg px-3 text-sm font-medium sm:min-h-8 sm:min-w-0 sm:text-xs ring-1 ring-neutral-300 ring-inset peer-focus-visible:ring-2 peer-focus-visible:ring-accent-500 ${
                      v === "PASS"
                        ? "peer-checked:bg-emerald-600 peer-checked:text-white peer-checked:ring-emerald-600"
                        : v === "FAIL"
                          ? "peer-checked:bg-red-600 peer-checked:text-white peer-checked:ring-red-600"
                          : "peer-checked:bg-neutral-600 peer-checked:text-white peer-checked:ring-neutral-600"
                    }`}
                  >
                    {v === "PASS" ? "Pass" : v === "FAIL" ? "Fail" : "N/A"}
                  </span>
                </label>
              ))}
            </span>
          </>
        )}
        {item.type === "NUMBER" && (
          <label className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">
            <span>
              {item.label}
              {describeLimits(item) && <span className="block text-xs text-neutral-500">OK: {describeLimits(item)}</span>}
            </span>
            <span className="flex flex-wrap items-center justify-end gap-2">
              <input
                name={name}
                type="number"
                step="any"
                value={raw}
                onChange={(e) => change({ raw: e.target.value }, true)}
                onBlur={flush}
                aria-invalid={!!outOfLimits}
                className={`input w-32 ${outOfLimits ? "ring-2 ring-red-500" : ""}`}
              />
              {item.unit && <span className="text-neutral-500">{item.unit}</span>}
              {outOfLimits && <span className="w-full text-right text-xs font-medium text-red-700">{outOfLimits === "HIGH" ? "Above" : "Below"} limit</span>}
            </span>
          </label>
        )}
        {item.type === "TEXT" && (
          <label className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">
            <span>{item.label}</span>
            <input name={name} value={raw} onChange={(e) => change({ raw: e.target.value }, true)} onBlur={flush} className="input sm:w-64" />
          </label>
        )}
        {!showNote && (
          <button type="button" onClick={() => setShowNote(true)} className="min-h-11 shrink-0 px-1 text-xs text-accent-700 hover:underline sm:min-h-8">
            + Note
          </button>
        )}
      </div>
      {showNote ? (
        <input
          name={`note-${index}`}
          value={note}
          onChange={(e) => change({ note: e.target.value }, true)}
          onBlur={flush}
          aria-label={`Note for ${item.label}`}
          placeholder="Note (e.g. what you found)"
          autoFocus={!draft?.note}
          className="input mt-2"
        />
      ) : (
        <input type="hidden" name={`note-${index}`} value="" />
      )}
      {notSaved && <p className="mt-1 text-xs font-medium text-red-700">Not saved yet</p>}
    </li>
  );
}
