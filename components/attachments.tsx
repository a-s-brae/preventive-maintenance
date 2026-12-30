import type { Attachment, User } from "@prisma/client";
import { deleteAttachment, setAssetPhoto } from "@/lib/actions";
import { formatDate } from "@/lib/forms";
import { formatBytes, isImage } from "@/lib/files";
import { userLabel } from "@/lib/queries";
import { ButtonForm, ConfirmButton, SubmitButton } from "./form";
import { Empty } from "./ui";
import { UploadButton } from "./upload-button";
import { Icon } from "./icons";

type Row = Attachment & { uploadedBy: User | null };

/** Photos as thumbnails, PDFs as a list, with upload and delete. */
export function Attachments({
  attachments,
  target,
  canUpload,
  canDelete,
  emptyText = "No photos or files yet.",
  mainPhoto,
}: {
  attachments: Row[];
  target: { workOrderId: string } | { assetId: string };
  canUpload: boolean;
  /** Whether this person may delete a given file. */
  canDelete: (a: Row) => boolean;
  /** Shown when there are none; null shows nothing (the upload button says it all). */
  emptyText?: string | null;
  /** Equipment only: which photo is its main one, for people who may change that. */
  mainPhoto?: { assetId: string; id: string | null };
}) {
  const photos = attachments.filter((a) => isImage(a.mimeType));
  const docs = attachments.filter((a) => !isImage(a.mimeType));
  return (
    <div className="space-y-4">
      {attachments.length === 0 && emptyText && <Empty>{emptyText}</Empty>}
      {photos.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {photos.map((a) => (
            <li key={a.id} className="group relative overflow-hidden rounded-xl bg-white ring-1 ring-neutral-200/70">
              <a href={`/files/${a.id}`} target="_blank" rel="noreferrer" title={a.fileName}>
                {/* eslint-disable-next-line @next/next/no-img-element -- served by our own auth-checked route */}
                <img src={`/files/${a.id}`} alt={a.fileName} loading="lazy" className="aspect-square w-full object-cover" />
              </a>
              <div className="flex items-center justify-between gap-1 px-2 py-1 text-xs text-neutral-500">
                <span className="truncate">
                  {formatDate(a.createdAt)} · {userLabel(a.uploadedBy)}
                </span>
                {canDelete(a) && (
                  <ConfirmButton action={deleteAttachment.bind(null, a.id)} message="Delete this photo?" className="link-danger -outline-offset-2">
                    Delete
                  </ConfirmButton>
                )}
              </div>
              {mainPhoto && (
                <div className="px-2 pb-1.5 text-xs">
                  {a.id === mainPhoto.id ? (
                    <span className="inline-flex items-center gap-1 py-1 font-medium text-emerald-700 max-md:min-h-11 pointer-coarse:min-h-11">
                      <Icon name="check" className="size-3.5" /> Main photo
                    </span>
                  ) : (
                    <ButtonForm action={setAssetPhoto.bind(null, mainPhoto.assetId, a.id)}>
                      <SubmitButton className="link inline-flex items-center gap-1 py-1 max-md:min-h-11 pointer-coarse:min-h-11">Use as main photo</SubmitButton>
                    </ButtonForm>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {docs.length > 0 && (
        <ul className="divide-y divide-neutral-100 rounded-xl bg-white text-sm ring-1 ring-neutral-200/70">
          {docs.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <a href={`/files/${a.id}`} target="_blank" rel="noreferrer" className="link flex min-w-0 items-center gap-2">
                <Icon name="file" className="size-4 text-neutral-500" />
                <span className="truncate">{a.fileName}</span>
              </a>
              <span className="flex shrink-0 items-center gap-3 text-xs text-neutral-500">
                {formatBytes(a.size)} · {formatDate(a.createdAt)}
                {canDelete(a) && (
                  <ConfirmButton action={deleteAttachment.bind(null, a.id)} message="Delete this file?" className="link-danger">
                    Delete
                  </ConfirmButton>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {canUpload && <UploadButton target={target} />}
    </div>
  );
}
