"use client";

import { useEffect, useId, useRef, useState } from "react";
import { FileUp, Loader2, Paperclip, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/api/client";
import type { FileOut, UploadPurpose } from "@/lib/api/types";
import { UPLOAD_ACCEPT, uploadFile, validateUpload } from "@/lib/api/upload";
import { formatBytes } from "@/lib/format";

interface PendingUpload {
  key: string;
  name: string;
  error?: string;
}

/**
 * Uploads through the 3-step upload-intent flow and reports the completed `FileOut`s.
 * Type and size are checked in the browser first; the API checks them again.
 */
export function FileUploader({
  purpose,
  files,
  onChange,
  multiple = true,
  label = "Attach files",
  disabled = false,
  accept = UPLOAD_ACCEPT,
}: {
  purpose: UploadPurpose;
  files: FileOut[];
  onChange: (files: FileOut[]) => void;
  multiple?: boolean;
  label?: string;
  disabled?: boolean;
  accept?: string;
}) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const filesRef = useRef(files);
  useEffect(() => {
    filesRef.current = files;
  }, [files]);

  async function handleFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    const chosen = Array.from(list);
    if (inputRef.current) inputRef.current.value = "";
    for (const file of chosen) {
      const key = `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2)}`;
      const problem = validateUpload(file);
      if (problem) {
        setPending((p) => [...p, { key, name: file.name, error: problem }]);
        continue;
      }
      setPending((p) => [...p, { key, name: file.name }]);
      try {
        const uploaded = await uploadFile(file, purpose);
        const next = multiple ? [...filesRef.current, uploaded] : [uploaded];
        filesRef.current = next;
        onChange(next);
        setPending((p) => p.filter((u) => u.key !== key));
      } catch (error) {
        setPending((p) => p.map((u) => (u.key === key ? { ...u, error: `${file.name}: ${errorMessage(error)}` } : u)));
      }
    }
  }

  const busy = pending.some((p) => !p.error);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          className="sr-only"
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          onChange={(e) => void handleFiles(e.target.files)}
        />
        <Button type="button" variant="outline" disabled={disabled} onClick={() => inputRef.current?.click()}>
          <FileUp aria-hidden="true" /> {label}
        </Button>
        <label htmlFor={inputId} className="text-xs text-muted-foreground">
          PDF, images, Office documents, CSV or ZIP · up to 25 MB each
        </label>
      </div>
      <ul className="space-y-1.5" aria-live="polite">
        {files.map((file) => (
          <li key={file.id} className="flex items-center gap-2 rounded-lg border bg-white px-3 py-2 text-sm">
            <Paperclip aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{file.original_name}</span>
            <span className="text-xs text-muted-foreground">{formatBytes(file.size_bytes)}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={disabled}
              aria-label={`Remove ${file.original_name}`}
              onClick={() => onChange(files.filter((f) => f.id !== file.id))}
            >
              <X aria-hidden="true" />
            </Button>
          </li>
        ))}
        {pending.map((p) => (
          <li
            key={p.key}
            className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${p.error ? "border-danger/30 bg-danger-bg text-danger" : "bg-white"}`}
          >
            {p.error ? null : <Loader2 aria-hidden="true" className="size-4 shrink-0 animate-spin" />}
            <span className="min-w-0 flex-1">{p.error ?? `Uploading ${p.name}…`}</span>
            {p.error ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Dismiss"
                onClick={() => setPending((list) => list.filter((u) => u.key !== p.key))}
              >
                <X aria-hidden="true" />
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {busy ? <span className="sr-only">Upload in progress</span> : null}
    </div>
  );
}
