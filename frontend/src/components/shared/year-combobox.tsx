"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "cn";
import { Input } from "@/components/ui/input";

/**
 * Searchable year picker (ARIA 1.2 combobox with a listbox popup). Type digits to filter
 * ("202" → 2020–2029, "8" → 2018, 2028), use ↑/↓ and Enter, or pick with the mouse. Only years
 * in [min, max] can be chosen; the server applies the same range.
 */
export function YearCombobox({
  id,
  value,
  onChange,
  min,
  max,
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
  placeholder = "Type or choose a year",
}: {
  id: string;
  value: number | null;
  onChange: (year: number) => void;
  min: number;
  max: number;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  placeholder?: string;
}) {
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  // What the user is typing; null when not editing, so the saved value is shown.
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const thisYear = new Date().getFullYear();

  const years = useMemo(() => {
    const all: number[] = [];
    for (let y = min; y <= max; y += 1) all.push(y);
    // A saved year outside today's window (older records) stays visible so it can be displayed.
    if (value && (value < min || value > max)) all.push(value);
    return all.sort((a, b) => a - b);
  }, [min, max, value]);

  const saved = value ? String(value) : "";
  const text = editing ?? saved;
  const query = editing !== null && editing !== saved ? editing : "";
  const filtered = query ? years.filter((y) => String(y).includes(query)) : years;

  function openList() {
    const selected = filtered.findIndex((y) => y === value);
    const current = filtered.findIndex((y) => y === thisYear);
    setActive(selected >= 0 ? selected : current >= 0 ? current : 0);
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [open, active]);

  function choose(year: number) {
    setEditing(null);
    setOpen(false);
    if (year !== value) onChange(year);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return openList();
      if (filtered.length === 0) return;
      setActive((i) => (e.key === "ArrowDown" ? Math.min(i + 1, filtered.length - 1) : Math.max(i - 1, 0)));
    } else if (e.key === "Enter") {
      if (open && filtered[active] !== undefined) {
        e.preventDefault();
        choose(filtered[active]);
      }
    } else if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        setOpen(false);
        setEditing(null);
      }
    } else if (e.key === "Home" && open) {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End" && open) {
      e.preventDefault();
      setActive(Math.max(filtered.length - 1, 0));
    }
  }

  const activeId = open && filtered[active] !== undefined ? `${listId}-${filtered[active]}` : undefined;

  return (
    <div className="relative">
      <Input
        id={id}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={activeId}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        inputMode="numeric"
        autoComplete="off"
        maxLength={4}
        placeholder={placeholder}
        className="pr-9"
        value={text}
        onFocus={openList}
        onClick={() => (open ? null : openList())}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, "").slice(0, 4);
          setEditing(digits);
          setActive(0);
          setOpen(true);
          const year = Number(digits);
          if (digits.length === 4 && year >= min && year <= max) {
            if (year !== value) onChange(year);
          }
        }}
        onBlur={() => {
          // An incomplete or out-of-range entry is never saved: the saved year shows again.
          setOpen(false);
          setEditing(null);
        }}
        onKeyDown={onKeyDown}
      />
      <ChevronDown
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground transition-transform",
          open && "rotate-180",
        )}
      />
      {open && filtered.length === 0 ? (
        <p id={listId} role="status" className="absolute z-30 mt-1.5 w-full rounded-xl border bg-white px-3 py-2 text-sm text-muted-foreground shadow-lg">
          No matching year between {min} and {max}
        </p>
      ) : open ? (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label="Years"
          className="absolute z-30 mt-1.5 max-h-60 w-full overflow-y-auto rounded-xl border bg-white p-1 shadow-lg"
        >
          {filtered.map((y, i) => (
              <li
                key={y}
                id={`${listId}-${y}`}
                role="option"
                aria-selected={y === value}
                data-index={i}
                // mousedown, not click: choosing must happen before the input's blur closes the list.
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(y);
                }}
                onMouseMove={() => setActive(i)}
                className={cn(
                  "flex min-h-10 cursor-pointer items-center justify-between rounded-lg px-3 text-sm",
                  i === active ? "bg-primary-soft/70 text-primary" : "text-foreground",
                  y === value && "font-semibold",
                )}
              >
                <span>
                  {y}
                  {y === thisYear ? <span className="ml-2 text-xs font-normal text-muted-foreground">This year</span> : null}
                </span>
                {y === value ? <Check aria-hidden="true" className="size-4 text-primary" /> : null}
              </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
