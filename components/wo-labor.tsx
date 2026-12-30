import type { LaborEntry, User } from "@prisma/client";
import { addLabor, deleteLabor, startTimer, stopTimer } from "@/lib/actions";
import { formatDate } from "@/lib/forms";
import { entryMinutes, formatMinutes, totalMinutes } from "@/lib/labor";
import { userLabel } from "@/lib/queries";
import { ButtonForm, ConfirmButton, SubmitButton } from "./form";
import { AddLaborForm } from "./labor-form";
import { Timer } from "./timer";
import { Icon } from "./icons";

type Entry = LaborEntry & { user: User | null };

export function WorkOrderLabor({
  workOrderId,
  entries,
  meId,
  canWork,
  canManage,
  open,
  canStart,
}: {
  workOrderId: string;
  entries: Entry[];
  meId: string;
  canWork: boolean;
  canManage: boolean;
  /** The work order isn't complete yet. */
  open: boolean;
  /** Off for removed equipment; a timer already running can still be stopped. */
  canStart: boolean;
}) {
  const now = new Date();
  const mine = entries.find((e) => !e.endedAt && e.userId === meId);
  const others = entries.filter((e) => !e.endedAt && e.userId !== meId);
  const done = entries.filter((e) => e.endedAt).sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm">
          {entries.length === 0 ? (
            <span className="text-neutral-500">No time logged yet.</span>
          ) : (
            <>
              Total: <strong className="font-semibold tabular-nums">{formatMinutes(totalMinutes(entries, now))}</strong>
            </>
          )}
          {others.length > 0 && (
            <span className="ml-2 text-neutral-500">
              ({others.map((e) => userLabel(e.user)).join(", ")} {others.length === 1 ? "is" : "are"} on the clock)
            </span>
          )}
        </div>
        {canWork && open && (
          mine ? (
            <ButtonForm action={stopTimer.bind(null, workOrderId)} className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-accent-100 px-2.5 py-1 font-medium text-accent-900 tabular-nums">
                <Icon name="timer" className="size-4" /> <Timer since={mine.startedAt.toISOString()} />
              </span>
              <SubmitButton className="btn-primary">
                Stop timer
              </SubmitButton>
            </ButtonForm>
          ) : canStart && (
            <ButtonForm action={startTimer.bind(null, workOrderId)}>
              <SubmitButton className="btn-secondary">
                <Icon name="timer" className="size-4" /> Start timer
              </SubmitButton>
            </ButtonForm>
          )
        )}
      </div>
      {done.length > 0 && (
        <ul className="divide-y divide-neutral-100 text-sm">
          {done.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                <strong className="font-medium tabular-nums">{formatMinutes(entryMinutes(e, now))}</strong>
                <span className="text-neutral-500">
                  {" "}
                  · {userLabel(e.user)} · {formatDate(e.startedAt)}
                  {e.note ? ` · ${e.note}` : ""}
                </span>
              </span>
              {canWork && (e.userId === meId || canManage) && (
                <ConfirmButton action={deleteLabor.bind(null, e.id)} message="Delete this time entry?" className="link-danger">
                  Delete
                </ConfirmButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {canWork && <AddLaborForm action={addLabor.bind(null, workOrderId)} />}
    </div>
  );
}
