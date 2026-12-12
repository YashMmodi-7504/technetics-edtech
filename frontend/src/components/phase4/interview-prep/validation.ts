import { FIELD_LIMITS } from "./content";

/** Validation messages (UX §3.1). An empty job description is valid: it means "job title only" (P-1). */
export function targetErrors(f: { title: string; jd: string; extra: string }) {
  const title = f.title.trim().length < FIELD_LIMITS.title.min ? `Enter the job title you are preparing for (at least ${FIELD_LIMITS.title.min} characters).` : null;
  const n = f.jd.trim().length;
  const jd =
    n === 0
      ? null
      : n < FIELD_LIMITS.jd.min
        ? `Job description is too short. Paste at least ${FIELD_LIMITS.jd.min} characters so the questions can match the job.`
        : n > FIELD_LIMITS.jd.max
          ? "Job description is too long. Shorten it to 8,000 characters or fewer."
          : null;
  const extra = f.extra.length > FIELD_LIMITS.extra.max ? `Additional information can be up to ${FIELD_LIMITS.extra.max.toLocaleString("en-IN")} characters.` : null;
  return { title, jd, extra };
}
