"use client";

import { useCallback, useState } from "react";
import { toast } from "@/lib/toast";
import { Loader2, Trash2 } from "lucide-react";
import { cn } from "cn";
import { PracticeTimer, RatingLegend, RatingScale } from "@/components/phase4/inputs";
import { ModuleIntro, StorageNote } from "@/components/phase4/shared";
import { VoiceRecorder } from "@/components/phase4/voice-recorder";
import { SectionCard } from "@/components/shared/page-header";
import { StarDisplay } from "@/components/shared/star-rating";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage, isApiError } from "@/lib/api/client";
import { formatSeconds, useDeleteSession, useLogSession, wordCount, type Phase4Overview } from "@/lib/api/phase4";

function LogForm({ data, elapsed }: { data: Phase4Overview; elapsed: number }) {
  const log = useLogSession();
  const [exercise, setExercise] = useState("intro_60");
  const [duration, setDuration] = useState<string>("");
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [reflection, setReflection] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [lo, hi] = data.content.limits.session_seconds;
  const [rMin, rMax] = data.content.limits.session_reflection_words;
  const seconds = duration === "" ? elapsed : Number(duration);
  const words = wordCount(reflection);
  const dims = data.content.speaking_dimensions;
  const ready = confirmed && dims.every((d) => ratings[d.key]) && words >= rMin && words <= rMax && seconds >= lo && seconds <= hi;
  const durationHint =
    seconds < lo
      ? `Logging is available once the duration is at least ${lo} seconds. Use the timer above or type the duration of your practice.`
      : seconds > hi
        ? `A session can be at most ${hi} seconds (${formatSeconds(hi)}). Enter the duration of one practice session.`
        : null;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    log.mutate(
      { exercise_key: exercise, duration_seconds: seconds, ratings, reflection, confirmed },
      {
        onSuccess: () => {
          toast.success("Practice session logged.");
          setRatings({});
          setReflection("");
          setConfirmed(false);
          setDuration("");
        },
        onError: (err) => {
          if (isApiError(err) && err.errors.length) setErrors(Object.fromEntries(err.errors.map((fe) => [fe.field ?? "form", fe.message])));
          else setErrors({ form: errorMessage(err) });
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate aria-label="Log a practice session" className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="exercise" className="text-sm font-medium">
            What did you practise?
          </label>
          <select
            id="exercise"
            className="h-10 w-full rounded-[10px] border border-input bg-white px-3 text-base lg:text-sm shadow-[0_1px_1px_rgba(11,27,52,0.03)] focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-primary/12 focus-visible:outline-none"
            value={exercise}
            onChange={(e) => setExercise(e.target.value)}
          >
            {data.content.exercises.map((x) => (
              <option key={x.key} value={x.key}>
                {x.label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="duration" className="text-sm font-medium">
            Duration in seconds ({lo}–{hi})
          </label>
          <Input
            id="duration"
            type="number"
            inputMode="numeric"
            min={lo}
            max={hi}
            value={duration === "" ? String(elapsed) : duration}
            aria-invalid={Boolean(errors.duration_seconds)}
            onChange={(e) => setDuration(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">Filled in from the timer ({formatSeconds(seconds || 0)}). You can adjust it.</p>
          {errors.duration_seconds ? <p className="text-xs text-danger">{errors.duration_seconds}</p> : null}
        </div>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">Rate yourself honestly</p>
        <RatingLegend />
        <div className="divide-y divide-border/70 overflow-hidden rounded-xl border bg-white">
          {dims.map((d) => (
            <RatingScale key={d.key} name={`session-${d.key}`} label={d.label} value={ratings[d.key]} onChange={(v) => setRatings((r) => ({ ...r, [d.key]: v }))} />
          ))}
        </div>
      </div>
      <div className="space-y-1">
        <label htmlFor="reflection" className="text-sm font-medium">
          Short reflection ({rMin}–{rMax} words): what went well, and one thing to improve?
        </label>
        <Textarea id="reflection" rows={3} value={reflection} maxLength={800} aria-invalid={Boolean(errors.reflection)} onChange={(e) => setReflection(e.target.value)} />
        <p className={cn("text-xs", words >= rMin && words <= rMax ? "text-success" : "text-muted-foreground")}>{words} words</p>
        {errors.reflection ? <p className="text-xs text-danger">{errors.reflection}</p> : null}
      </div>
      <label className="flex items-start gap-2 rounded-lg border bg-white px-3 py-2 text-sm">
        <Checkbox checked={confirmed} onCheckedChange={(v) => setConfirmed(v === true)} className="mt-0.5" />
        <span>I confirm I completed this practice session aloud.</span>
      </label>
      {errors.confirmed ? <p className="text-xs text-danger">{errors.confirmed}</p> : null}
      {errors.form ? <p className="text-xs text-danger">{errors.form}</p> : null}
      <Button type="submit" disabled={!ready || log.isPending} aria-describedby={durationHint ? "duration-hint" : undefined}>
        {log.isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
        Log practice session
      </Button>
      {durationHint ? (
        <p id="duration-hint" className="text-xs text-muted-foreground" aria-live="polite">
          {durationHint}
        </p>
      ) : null}
    </form>
  );
}

function SessionList({ data }: { data: Phase4Overview }) {
  const remove = useDeleteSession();
  const labels = new Map(data.content.speaking_dimensions.map((d) => [d.key, d.label]));
  if (!data.practice_sessions.length) return <p className="text-sm text-muted-foreground">No sessions logged yet.</p>;
  return (
    <ol className="space-y-2">
      {data.practice_sessions.map((s) => (
        <li key={s.id} className="rounded-lg border bg-white p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-sm font-medium">
                {s.exercise} · {formatSeconds(s.duration_seconds)}
              </p>
              <p className="text-xs text-muted-foreground">{new Date(s.created_at).toLocaleString()}</p>
            </div>
            {data.editable ? (
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Delete the ${s.exercise} session`}
                disabled={remove.isPending}
                onClick={() => remove.mutate(s.id, { onError: (e) => toast.error(errorMessage(e)) })}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            ) : null}
          </div>
          <p className="mt-1 text-sm">{s.reflection}</p>
          <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
            {Object.entries(s.ratings).map(([k, v]) => (
              <span key={k} className="inline-flex items-center gap-1">
                {labels.get(k) ?? k}: <StarDisplay value={v} />
              </span>
            ))}
          </p>
        </li>
      ))}
    </ol>
  );
}

/** Speaking Practice (module 3), shown in step A3 · Foundations. */
export function Speaking({ data }: { data: Phase4Overview }) {
  const [elapsed, setElapsed] = useState(0);
  const onElapsed = useCallback((s: number) => setElapsed(s), []);
  const lessons = data.content.modules.find((m) => m.key === "speaking")?.lessons ?? [];
  return (
    <div className="space-y-5">
      <ModuleIntro data={data} module="speaking" />
      <SectionCard title="Six things to practise">
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {lessons.map((l) => (
            <li key={l.key} className="rounded-xl border bg-white p-4 transition-shadow duration-150 hover:shadow-card">
              <p className="text-card-title">{l.title}</p>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-[13px] leading-relaxed text-muted-foreground">
                {l.points.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </SectionCard>
      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <PracticeTimer presets={[30, 60, 120, 180, 420]} defaultTarget={60} onElapsedChange={onElapsed} />
        <VoiceRecorder exercise={{ id: "speaking", title: "Speaking practice" }} />
      </div>
      <StorageNote data={data} />
      {data.editable ? (
        <SectionCard title="Log a practice session" description={`Logged sessions: ${data.practice_session_count}. Log at least three.`}>
          <LogForm data={data} elapsed={elapsed} />
        </SectionCard>
      ) : null}
      <SectionCard title="Your practice log">
        <SessionList data={data} />
      </SectionCard>
    </div>
  );
}
