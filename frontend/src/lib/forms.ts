import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import { isApiError } from "@/lib/api/client";

/**
 * Maps problem+json field `errors` onto react-hook-form fields.
 * Field names may arrive dotted (`guardian.email`) or with a `body.` prefix
 * (FastAPI style); both are normalised. Returns the errors that matched no field.
 */
export function applyApiFieldErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  knownFields: readonly string[],
): { field: string; message: string }[] {
  if (!isApiError(error)) return [];
  const unmatched: { field: string; message: string }[] = [];
  for (const fe of error.errors) {
    const field = normaliseField(fe.field);
    if (knownFields.includes(field)) {
      setError(field as Path<T>, { type: "server", message: fe.message });
    } else {
      unmatched.push(fe);
    }
  }
  return unmatched;
}

export function normaliseField(field: string): string {
  return field.replace(/^body\./, "").replace(/\[(\d+)\]/g, ".$1");
}
