"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ALLOWED_TYPES, fileType, MAX_BYTES, PIECE_BYTES } from "@/lib/files";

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

/** Upload one file, in pieces. Returns what went wrong, or null. */
export async function uploadFile(original: File, target: Target): Promise<string | null> {
  const file = await shrinkImage(original);
  if (file.size > MAX_BYTES) return `${original.name} is too big (${MAX_BYTES / 1024 / 1024} MB max)`;
  let id = "";
  try {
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
      if (!res.ok) return reply?.error ?? `Couldn't upload ${original.name}`;
      id = reply.id;
    }
    return null;
  } catch {
    return `Couldn't upload ${original.name} — check your connection`;
  }
}

export function UploadButton({ target }: { target: Target }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function upload(files: FileList) {
    setError(null);
    const list = [...files];
    for (const [i, original] of list.entries()) {
      setStatus(list.length > 1 ? `Uploading ${i + 1} of ${list.length}…` : "Uploading…");
      const problem = await uploadFile(original, target);
      if (problem) setError(problem);
    }
    setStatus(null);
    if (input.current) input.current.value = "";
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <label className={`btn-secondary cursor-pointer ${status ? "pointer-events-none opacity-60" : ""}`}>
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
      {error && <span className="text-sm text-red-700">{error}</span>}
    </div>
  );
}
