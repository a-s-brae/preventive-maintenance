"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { setAssetPhoto } from "@/lib/actions";
import { FormError } from "./form";
import { Icon } from "./icons";
import { uploadFile } from "./upload-button";

const TILE = "size-20 shrink-0 rounded-xl sm:size-24";

/** A machine's photo beside its name: tap to see it large, or to add one. */
export function EquipmentPhoto({ assetId, photoId, name, canEdit }: { assetId: string; photoId: string | null; name: string; canEdit: boolean }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pick(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = ""; // so the same picture can be picked again
    if (!file) return;
    if (!file.type.startsWith("image/")) return setError("Pick a photo (JPEG, PNG or WebP).");
    setError(null);
    setBusy(true);
    const { id, problem } = await uploadFile(file, { assetId });
    let failed = problem ?? null;
    if (id) {
      try {
        await setAssetPhoto(assetId, id);
      } catch (e) {
        failed = "The photo is on the Files tab, but it couldn't be made the main photo. Try again there.";
        // Show it there. Not when the connection went: see UploadButton.
        if (e instanceof Error && "digest" in e) router.refresh();
      }
    }
    setBusy(false);
    setError(failed);
    if (!failed) dialog.current?.close();
    // Closed while it was uploading: open again to say what went wrong.
    else if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }

  const picker = (
    <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} className="sr-only" onChange={(e) => pick(e.currentTarget)} />
  );
  const status = (
    <span role="status" className="sr-only">
      {busy && "Uploading the photo"}
    </span>
  );
  const focus = "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent-600";

  if (!photoId) {
    if (!canEdit) return null;
    return (
      <div className="shrink-0 max-w-full">
        {status}
        <label
          className={`press flex cursor-pointer flex-col items-center justify-center gap-1 border border-dashed border-field text-xs text-neutral-600 hover:bg-white hover:text-ink ${TILE} ${focus} ${busy ? "pointer-events-none" : ""}`}
        >
          <Icon name={busy ? "spinner" : "camera"} className={busy ? "size-5 animate-spin" : "size-5"} />
          {busy ? "Uploading…" : "Add photo"}
          {picker}
        </label>
        {error && (
          <div className="mt-2 max-w-60 max-sm:max-w-36">
            <FormError error={error} />
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()} aria-label={`Photo of ${name}: see it large`} className={`press overflow-hidden bg-neutral-900/6 ring-1 ring-neutral-900/10 ${TILE}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- served by our own auth-checked route */}
        <img src={`/files/${photoId}?small`} alt="" className="size-full object-cover" />
      </button>
      <dialog
        ref={dialog}
        aria-label={`Photo of ${name}`}
        onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
        onClose={() => setError(null)}
        className="confirm m-auto w-full max-w-3xl overflow-y-auto rounded-2xl bg-white text-ink shadow-xl max-sm:mb-0 max-sm:max-w-none max-sm:rounded-b-none"
      >
        {/* Lazy, so the full-size photo is only fetched once this is open. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/files/${photoId}`} alt={`Photo of ${name}`} loading="lazy" className="h-[min(65dvh,36rem)] w-full bg-neutral-900/6 object-contain" />
        <div className="space-y-3 p-4 max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]">
          {status}
          <FormError error={error} />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Link href={`/assets/${assetId}?tab=files`} onClick={() => dialog.current?.close()} className="link mr-auto inline-flex min-h-11 items-center text-sm">
              All photos and files
            </Link>
            {canEdit && (
              <label className={`btn-secondary cursor-pointer ${focus} ${busy ? "pointer-events-none opacity-60" : ""}`}>
                <Icon name={busy ? "spinner" : "camera"} className={busy ? "size-4 animate-spin" : "size-4"} />
                {busy ? "Uploading…" : "Change photo"}
                {picker}
              </label>
            )}
            <button type="button" onClick={() => dialog.current?.close()} className="btn-primary">
              Close
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
