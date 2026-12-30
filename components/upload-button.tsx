"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ALLOWED_TYPES, fileType, MAX_BYTES, PIECE_BYTES } from "@/lib/files";
import { FormError } from "./form";
import { Icon } from "./icons";

/** Longest side, in pixels, that photos are shrunk to before uploading. */
const MAX_SIDE = 1600;

/** Shrink big photos in the browser so a phone picture is ~300 KB, not 5 MB. */
async function shrinkImage(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size < 1.5 * 1024 * 1024) return file;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
  if (!blob) return file;
  return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
}

type Target = { workOrderId: string } | { assetId: string };

/** The connection went, perhaps after the file arrived. */
export const LOST = "We lost the connection, so it may not have been added. Reload this page to check before adding it again.";

/** Upload one file, in pieces. Returns its id, or what went wrong (without the file's name). */
export async function uploadFile(original: File, target: Target): Promise<{ id: string; problem?: undefined } | { id?: undefined; problem: string }> {
  try {
    const file = await shrinkImage(original);
    if (file.size > MAX_BYTES) return { problem: `Too big (${MAX_BYTES / 1024 / 1024} MB max)` };
    let id = "";
    for (let part = 0; part === 0 || part * PIECE_BYTES < file.size; part++) {
      const body = new FormData();
      body.set("file", file.slice(part * PIECE_BYTES, (part + 1) * PIECE_BYTES), file.name);
      body.set("type", fileType(file));
      body.set("size", String(file.size));
      body.set("part", String(part));
      body.set("id", id);
      for (const [k, v] of Object.entries(target)) body.set(k, v);
      const res = await fetch("/api/files", { method: "POST", body });
      const reply = await res.json().catch(() => null);
      if (!res.ok) return { problem: reply?.error ?? "Something went wrong. Try again." };
      id = reply.id;
    }
    return { id };
  } catch {
    return { problem: LOST };
  }
}

export function UploadButton({ target }: { target: Target }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ name: string; problem: string }[]>([]);

  async function upload(files: FileList) {
    setFailed([]);
    const list = [...files];
    let lost = false;
    for (const [i, original] of list.entries()) {
      setStatus(list.length > 1 ? `Uploading ${i + 1} of ${list.length}…` : "Uploading…");
      const { problem } = await uploadFile(original, target);
      if (problem) setFailed((all) => [...all, { name: original.name, problem }]);
      if (problem === LOST) lost = true;
    }
    setStatus(null);
    if (input.current) input.current.value = "";
    // Without a connection, a refresh would replace the page, and this list, with the browser's error.
    if (!lost) router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <span role="status" className="sr-only">
        {status}
      </span>
      <label className={`btn-secondary cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent-500 ${status ? "pointer-events-none opacity-60" : ""}`}>
        {status && <Icon name="spinner" className="size-4 animate-spin" />}
        {status ?? "+ Add photo or document"}
        <input
          ref={input}
          type="file"
          multiple
          accept={`${ALLOWED_TYPES.join(",")},.docx`}
          className="sr-only"
          onChange={(e) => e.target.files?.length && upload(e.target.files)}
        />
      </label>
      {failed.length > 0 && !status && (
        <FormError
          error={
            <>
              <p className="font-medium">{failed.length === 1 ? "1 file had a problem:" : `${failed.length} files had a problem:`}</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 break-words">
                {failed.map((f, i) => (
                  <li key={i}>
                    {f.name}: {f.problem}
                  </li>
                ))}
              </ul>
            </>
          }
        />
      )}
    </div>
  );
}
