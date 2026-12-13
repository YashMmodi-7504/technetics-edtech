"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "@/lib/toast";
import { CheckCircle2, Lightbulb, Loader2, Pause, Play, RotateCcw, Timer, XCircle } from "lucide-react";
import { cn } from "cn";
import { StarRating } from "@/components/shared/star-rating";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage, isApiError } from "@/lib/api/client";
import {
  formatSeconds,
  overclaims,
  speakingSeconds,
  useClearResponse,
  useSaveResponse,
  wordCount,
  type ItemContent,
  type Phase4Overview,
  type SavedResponse,
} from "@/lib/api/phase4";

/** Warn before leaving the page with unsaved text (browser navigation and reloads). */
export function useUnsavedWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);
}

/** Estimated speaking time more than this share above the target triggers an advisory. */
export const TIME_ADVISORY_TOLERANCE = 0.2;

/**
 * Live word count against the accepted range, with estimated speaking time.
 * The word range alone decides validity; running long is only an advisory and never blocks saving.
 */
export function WordMeter({ text, min, max, wpm, targetSeconds }: { text: string; min: number; max: number; wpm: number; targetSeconds?: number | null }) {
  const words = wordCount(text);
  const inRange = words >= min && words <= max;
  const state = words === 0 ? "empty" : words < min ? "short" : words > max ? "long" : "ok";
  const exactSeconds = (words * 60) / wpm; // compare unrounded, so the threshold is exact
  const overTarget = Boolean(targetSeconds) && words > 0 && exactSeconds > (targetSeconds ?? 0) * (1 + TIME_ADVISORY_TOLERANCE);
  return (
    <div className="space-y-1" aria-live="polite">
      <p className={cn("flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs", inRange ? "text-success" : "text-muted-foreground")}>
        <span data-testid="word-count">
          {words} {words === 1 ? "word" : "words"} · aim for {min}–{max}
          {state === "short" ? ` (${min - words} more needed)` : state === "long" ? ` (${words - max} too many)` : ""}
        </span>
        <span data-testid="spoken-estimate" className={cn(overTarget && "font-medium text-warning")}>
          ≈ {formatSeconds(speakingSeconds(words, wpm))} spoken
          {targetSeconds ? ` · target ${formatSeconds(targetSeconds)}` : ""}
        </span>
      </p>
      {overTarget && targetSeconds ? (
        <p data-testid="time-advisory" className="flex items-start gap-1.5 rounded-lg border border-warning/30 bg-warning-bg px-2.5 py-1.5 text-xs">
          <Timer aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-warning" />
          <span>
            This would take about {formatSeconds(speakingSeconds(words, wpm))} to say, {Math.ceil((exactSeconds / targetSeconds - 1) * 100)}% longer than the{" "}
            {formatSeconds(targetSeconds)} target. Consider trimming it so you can speak calmly. This is advice only; you can still save.
          </span>
        </p>
      ) : null}
    </div>
  );
}

export function HumilityHint({ texts, data }: { texts: string[]; data: Phase4Overview }) {
  const found = Array.from(new Set(texts.flatMap((t) => overclaims(t, data.content.overclaim_phrases))));
  if (!found.length) return null;
  return (
    <p className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-bg px-3 py-2 text-xs" role="note">
      <Lightbulb aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-warning" />
      <span>
        You used {found.map((f) => `“${f}”`).join(", ")}. {data.content.humility_hint} (This is a suggestion, not an error.)
      </span>
    </p>
  );
}

/** A 1-5 rating shown as five selectable stars (the shared StarRating); the value is still a number 1-5. */
export function RatingScale({
  name,
  label,
  value,
  onChange,
  disabled,
}: {
  name: string;
  label: string;
  value: number | undefined;
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  return <StarRating name={name} label={label} value={value} onChange={onChange} disabled={disabled} />;
}

export function RatingLegend() {
  return <p className="text-xs text-muted-foreground">1 star = needs a lot of work · 3 stars = getting there · 5 stars = confident</p>;
}

type FieldErrors = Partial<Record<"response" | "question" | "reflection" | "form", string>>;

function toFieldErrors(err: unknown): FieldErrors {
  if (isApiError(err) && err.errors.length) {
    const out: FieldErrors = {};
    for (const fe of err.errors) {
      if (fe.field === "response" || fe.field === "question" || fe.field === "reflection") out[fe.field] = fe.message;
    }
    return Object.keys(out).length ? out : { form: errorMessage(err) };
  }
  return { form: errorMessage(err) };
}

/** One written answer: textarea, live word count, optional question/reflection, Save and Clear. */
export function TextResponse({
  item,
  saved,
  data,
  rows = 5,
}: {
  item: ItemContent;
  saved: SavedResponse | undefined;
  data: Phase4Overview;
  rows?: number;
}) {
  const save = useSaveResponse();
  const clear = useClearResponse();
  const [response, setResponse] = useState(saved?.response ?? "");
  const [question, setQuestion] = useState(saved?.question ?? "");
  const [reflection, setReflection] = useState(saved?.reflection ?? "");
  const [errors, setErrors] = useState<FieldErrors>({});
  const editable = data.editable;
  const dirty =
    response !== (saved?.response ?? "") || question !== (saved?.question ?? "") || reflection !== (saved?.reflection ?? "");
  useUnsavedWarning(dirty);
  const id = item.key.replace(/\./g, "-");
  const [qMin, qMax] = data.content.limits.question_words;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    save.mutate(
      {
        key: item.key,
        response,
        question: item.has_question ? question : null,
        reflection: item.allows_reflection && reflection.trim() ? reflection : null,
      },
      {
        onSuccess: (view) => {
          const stored = view.responses[item.key];
          if (stored) {
            setResponse(stored.response);
            setQuestion(stored.question ?? "");
            setReflection(stored.reflection ?? "");
          }
          toast.success(`${item.title} saved.`);
        },
        onError: (err) => setErrors(toFieldErrors(err)),
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate aria-label={item.title} className={cn("space-y-3 rounded-2xl border bg-white p-5 shadow-card transition-[border-color,box-shadow] duration-150 hover:shadow-card-hover", saved?.valid && !dirty && "border-mint-strong/25")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-card-title">{item.title}</h3>
          <p className="text-sm">{item.prompt}</p>
          {item.hint ? <p className="text-xs text-muted-foreground">Tip: {item.hint}</p> : null}
        </div>
        {saved?.valid && !dirty ? (
          <span className="flex shrink-0 items-center gap-1 text-xs font-medium whitespace-nowrap text-success">
            <CheckCircle2 aria-hidden="true" className="size-3.5" /> Saved
          </span>
        ) : dirty ? (
          <span className="shrink-0 text-xs font-medium whitespace-nowrap text-warning">Unsaved changes</span>
        ) : null}
      </div>
      {item.original ? (
        <p className="rounded-lg border border-danger/20 bg-danger-bg px-3 py-2 text-sm">
          <span className="font-medium">Message to improve:</span> “{item.original}”
        </p>
      ) : null}
      {item.example ? (
        <p className="flex items-start gap-2 rounded-lg border border-dashed bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
          <Lightbulb aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-primary" /> {item.example}
        </p>
      ) : null}
      {item.has_question ? (
        <div className="space-y-1">
          <label htmlFor={`${id}-q`} className="text-xs font-medium">
            The question you expect ({qMin}–{qMax} words)
          </label>
          <Input id={`${id}-q`} value={question} maxLength={300} disabled={!editable} aria-invalid={Boolean(errors.question)} onChange={(e) => setQuestion(e.target.value)} />
          {errors.question ? <p className="text-xs text-danger">{errors.question}</p> : null}
        </div>
      ) : null}
      <div className="space-y-1">
        <label htmlFor={`${id}-r`} className="sr-only">
          {item.title}: your answer
        </label>
        <Textarea
          id={`${id}-r`}
          rows={rows}
          value={response}
          maxLength={4000}
          disabled={!editable}
          aria-invalid={Boolean(errors.response)}
          placeholder="Write in your own words…"
          onChange={(e) => setResponse(e.target.value)}
        />
        <WordMeter text={response} min={item.min_words} max={item.max_words} wpm={data.content.words_per_minute} targetSeconds={item.target_seconds} />
        {errors.response ? (
          <p className="flex items-start gap-1 text-xs text-danger">
            <XCircle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" /> {errors.response}
          </p>
        ) : saved && !saved.valid && !dirty && saved.problem ? (
          <p className="text-xs text-danger">{saved.problem}</p>
        ) : null}
      </div>
      {item.allows_reflection ? (
        <div className="space-y-1">
          <label htmlFor={`${id}-f`} className="text-xs font-medium">
            Reflection (optional): what would you improve next time?
          </label>
          <Textarea
            id={`${id}-f`}
            rows={2}
            value={reflection}
            maxLength={1500}
            disabled={!editable}
            aria-invalid={Boolean(errors.reflection)}
            onChange={(e) => setReflection(e.target.value)}
          />
          {errors.reflection ? <p className="text-xs text-danger">{errors.reflection}</p> : null}
        </div>
      ) : null}
      <HumilityHint texts={[response, question, reflection]} data={data} />
      {errors.form ? <p className="text-xs text-danger">{errors.form}</p> : null}
      {editable ? (
        <div className="flex gap-1.5">
          <Button type="submit" size="sm" disabled={save.isPending || !dirty || !response.trim()}>
            {save.isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            Save
          </Button>
          {saved ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={clear.isPending}
              onClick={() =>
                clear.mutate(item.key, {
                  onSuccess: () => {
                    setResponse("");
                    setQuestion("");
                    setReflection("");
                    setErrors({});
                  },
                  onError: (e) => toast.error(errorMessage(e)),
                })
              }
            >
              Clear
            </Button>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}

/**
 * A practice timer that runs only in the browser. It never uses the microphone or camera; voice
 * recording is a separate, opt-in component (`./voice-recorder`).
 * Elapsed time is measured from timestamps, so it stays accurate if the tab is throttled.
 */
export function PracticeTimer({
  presets,
  defaultTarget,
  onElapsedChange,
  label = "Practice timer",
}: {
  presets: number[];
  defaultTarget: number;
  onElapsedChange?: (seconds: number) => void;
  label?: string;
}) {
  const [target, setTarget] = useState(defaultTarget);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [running, setRunning] = useState(false);
  const startedAt = useRef<number | null>(null);
  const baseMs = useRef(0);

  useEffect(() => {
    if (!running) return;
    const tick = window.setInterval(() => {
      if (startedAt.current !== null) setElapsedMs(baseMs.current + Date.now() - startedAt.current);
    }, 250);
    return () => window.clearInterval(tick);
  }, [running]);

  const seconds = Math.floor(elapsedMs / 1000);
  useEffect(() => {
    onElapsedChange?.(seconds);
  }, [seconds, onElapsedChange]);

  const over = seconds > target;
  const pct = Math.min(100, (seconds / target) * 100);

  function start() {
    startedAt.current = Date.now();
    setRunning(true);
  }
  function pause() {
    if (startedAt.current !== null) baseMs.current += Date.now() - startedAt.current;
    startedAt.current = null;
    setElapsedMs(baseMs.current);
    setRunning(false);
  }
  function reset() {
    startedAt.current = null;
    baseMs.current = 0;
    setElapsedMs(0);
    setRunning(false);
  }

  return (
    <div className="rounded-2xl border border-cyan-strong/15 bg-gradient-to-br from-sky to-cyan-soft p-5 shadow-card" role="group" aria-label={label}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-primary">
          <Timer aria-hidden="true" className="size-4" /> {label}
        </p>
        <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Target time">
          {presets.map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={target === p}
              disabled={running}
              onClick={() => setTarget(p)}
              className={cn(
                "rounded-md border px-2 py-1 text-xs font-medium disabled:opacity-60",
                target === p ? "border-primary bg-primary text-primary-foreground" : "border-input bg-white text-muted-foreground hover:border-primary",
              )}
            >
              {formatSeconds(p)}
            </button>
          ))}
        </div>
      </div>
      {running ? (
        <p className="mt-1 text-right text-xs text-muted-foreground" data-testid="preset-hint">
          Pause the timer to change the target time.
        </p>
      ) : null}
      <p className={cn("mt-3 font-heading text-4xl font-bold tracking-tight tabular-nums", over ? "text-warning" : "text-foreground")} data-testid="timer-display">
        {formatSeconds(seconds)}
        <span className="ml-2 text-sm font-normal text-muted-foreground">/ {formatSeconds(target)}</span>
      </p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-white" aria-hidden="true">
        <div className={cn("h-full transition-all", over ? "bg-warning" : "bg-primary")} style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1 min-h-4 text-xs text-muted-foreground" aria-live="polite">
        {over ? `Time is up: ${formatSeconds(seconds - target)} over the target. Finish your sentence calmly.` : seconds > 0 && !running ? "Paused." : ""}
      </p>
      <div className="mt-2 flex gap-1.5">
        {running ? (
          <Button type="button" size="sm" variant="secondary" onClick={pause}>
            <Pause aria-hidden="true" /> Pause
          </Button>
        ) : (
          <Button type="button" size="sm" onClick={start}>
            <Play aria-hidden="true" /> {seconds > 0 ? "Resume" : "Start"}
          </Button>
        )}
        <Button type="button" size="sm" variant="ghost" onClick={reset} disabled={seconds === 0 && !running}>
          <RotateCcw aria-hidden="true" /> Reset
        </Button>
      </div>
    </div>
  );
}
