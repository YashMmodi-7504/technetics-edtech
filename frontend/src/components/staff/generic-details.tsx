import { DetailList } from "@/components/shared/page-header";
import { formatDateTime, humanize } from "@/lib/format";

function render(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") {
    return /^\d{4}-\d{2}-\d{2}T/.test(value) ? formatDateTime(value) : value;
  }
  if (Array.isArray(value)) {
    return value.map((v) => (typeof v === "object" && v !== null ? summarise(v as Record<string, unknown>) : render(v))).join(", ") || "—";
  }
  if (typeof value === "object") return summarise(value as Record<string, unknown>);
  return String(value);
}

function summarise(obj: Record<string, unknown>): string {
  for (const key of ["title", "full_name", "name", "label", "status"]) {
    if (typeof obj[key] === "string") return obj[key] as string;
  }
  return Object.entries(obj)
    .filter(([, v]) => v === null || typeof v !== "object")
    .map(([k, v]) => `${humanize(k)}: ${render(v)}`)
    .join(" · ");
}

/**
 * Read-only rendering for objects whose shape contract r1 leaves open (`{...}`),
 * e.g. the staff student profile and career summary. Skips ids and nested arrays of objects.
 */
export function GenericDetails({ data, hide = [] }: { data: Record<string, unknown> | null | undefined; hide?: string[] }) {
  if (!data) return <p className="text-sm text-muted-foreground">No information yet.</p>;
  const items = Object.entries(data)
    .filter(([k]) => k !== "id" && !k.endsWith("_id") && !hide.includes(k))
    .map(([k, v]) => ({ label: humanize(k), value: render(v) }));
  if (items.length === 0) return <p className="text-sm text-muted-foreground">No information yet.</p>;
  return <DetailList items={items} />;
}
