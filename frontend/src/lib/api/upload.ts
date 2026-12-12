import { api, apiRequest } from "./client";
import type { FileOut, UploadIntent, UploadPurpose } from "./types";

/** Allowed upload types and limit (doc 16 §3 Files). */
export const UPLOAD_MAX_BYTES = 25 * 1024 * 1024;

export const UPLOAD_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
  zip: "application/zip",
};

export const UPLOAD_ACCEPT = Object.keys(UPLOAD_TYPES)
  .map((ext) => `.${ext}`)
  .join(",");

export function fileExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
}

/** Returns a user-facing reason when the file can't be uploaded, otherwise null. */
export function validateUpload(file: File): string | null {
  const ext = fileExtension(file.name);
  if (!UPLOAD_TYPES[ext]) {
    return `${file.name}: this file type isn't allowed. Use PDF, PNG, JPG, WEBP, DOCX, PPTX, XLSX, CSV or ZIP.`;
  }
  if (file.size > UPLOAD_MAX_BYTES) return `${file.name}: files must be 25 MB or smaller.`;
  if (file.size === 0) return `${file.name}: the file is empty.`;
  return null;
}

/**
 * The 3-step upload-intent flow:
 * 1. `POST /files/upload-intents` → `{file_id, upload_url, method, headers}`
 * 2. `PUT upload_url` with the raw bytes, the returned headers and `X-CSRF-Token`
 * 3. `POST /files/{file_id}/complete` → `FileOut`
 */
export async function uploadFile(file: File, purpose: UploadPurpose, signal?: AbortSignal): Promise<FileOut> {
  const problem = validateUpload(file);
  if (problem) throw new Error(problem);

  const ext = fileExtension(file.name);
  const contentType = file.type || UPLOAD_TYPES[ext];

  const intent = await api.post<UploadIntent>(
    "/files/upload-intents",
    { filename: file.name, content_type: contentType, size_bytes: file.size, purpose },
    { signal },
  );

  // apiRequest adds X-CSRF-Token for PUT and applies refresh-once on token expiry.
  await apiRequest<void>(intent.upload_url, {
    method: intent.method || "PUT",
    body: file,
    headers: intent.headers,
    signal,
  });

  return api.post<FileOut>(`/files/${encodeURIComponent(intent.file_id)}/complete`, undefined, { signal });
}
