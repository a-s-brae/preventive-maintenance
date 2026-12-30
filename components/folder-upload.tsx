"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { fileType } from "@/lib/files";
import { matchFolder, type FolderAsset, type FolderMatch } from "@/lib/folder-match";
import { FormError } from "./form";
import { Icon } from "./icons";
import { LOST, uploadFile } from "./upload-button";

type Row = FolderMatch & { file: File; done?: boolean; /** The upload was tried and didn't work. */ failed?: boolean };

/** Pick a folder → see which machine each file goes to → attach them. */
export function FolderUpload({ assets }: { assets: FolderAsset[] }) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [progress, setProgress] = useState<string | null>(null);

  const pick = (list: FileList | null) => {
    const files = new Map([...(list ?? [])].map((f) => [f.webkitRelativePath || f.name, f]));
    const matches = matchFolder([...files].map(([path, f]) => ({ path, type: fileType(f), size: f.size })), assets);
    setRows(files.size ? matches.map((m) => ({ ...m, file: files.get(m.path)! })) : null);
  };

  const ready = rows?.filter((r) => !r.problem && !r.done) ?? [];
  const failed = rows?.filter((r) => r.failed).length ?? 0;
  const done = rows?.filter((r) => r.done).length ?? 0;

  async function attach() {
    let lost = false;
    for (const [i, row] of ready.entries()) {
      setProgress(`Attaching ${i + 1} of ${ready.length}…`);
      const { problem = null } = await uploadFile(row.file, { assetId: row.asset!.id });
      if (problem === LOST) lost = true;
      setRows((all) => all!.map((r) => (r.path === row.path ? { ...r, problem, done: !problem, failed: !!problem } : r)));
    }
    setProgress(null);
    if (!lost) router.refresh(); // see UploadButton
  }

  return (
    <div className="space-y-4">
      <label className="block">
        <span className="mb-1 block text-sm font-medium text-neutral-700">Folder</span>
        <input
          type="file"
          multiple
          disabled={!!progress}
          {...{ webkitdirectory: "" }}
          onChange={(e) => pick(e.target.files)}
          className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-neutral-100 file:px-3 file:py-2 file:text-sm file:font-medium hover:file:bg-neutral-200"
        />
      </label>
      {rows && (
        <>
          <div className="-mx-4 max-h-[28rem] overflow-auto border-y border-neutral-200 sm:mx-0 sm:rounded-lg sm:border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white text-left text-xs text-neutral-500 shadow-[0_1px_0_#e2e8f0]">
                <tr>
                  <th className="px-3 py-2 font-medium">File</th>
                  <th className="px-3 py-2 font-medium">Machine</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {rows.map((r) => (
                  <tr key={r.path}>
                    <td className="px-3 py-1.5 break-words">{r.fileName}</td>
                    <td className="px-3 py-1.5">{r.asset?.name ?? r.folder}</td>
                    <td className={`px-3 py-1.5 text-xs ${r.done ? "text-emerald-800" : r.problem && r.problem !== "Already attached" ? "text-red-700" : "text-neutral-600"}`}>
                      {r.done ? "Attached" : (r.problem ?? "Ready")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {failed > 0 && !progress && (
            <FormError
              error={`${failed} ${failed === 1 ? "file" : "files"} had a problem: see the list. To try again, reload this page and pick the same folder. Files that did attach are skipped.`}
            />
          )}
          <div className="flex flex-wrap items-center gap-3">
            {(ready.length > 0 || progress) && (
              <button type="button" onClick={attach} disabled={!!progress} className="btn-primary">
                {progress && <Icon name="spinner" className="size-4 animate-spin" />}
                {progress ?? `Attach ${ready.length} file${ready.length === 1 ? "" : "s"}`}
              </button>
            )}
            <p role="status" className="text-sm text-neutral-600">
              {progress ? "Keep this page open until it finishes." : done > 0 ? `${done} attached.` : ready.length === 0 ? "Nothing new to attach." : ""}
            </p>
            {done > 0 && !progress && (
              <Link href="/assets" className="btn-secondary">
                Go to equipment
              </Link>
            )}
          </div>
        </>
      )}
    </div>
  );
}
