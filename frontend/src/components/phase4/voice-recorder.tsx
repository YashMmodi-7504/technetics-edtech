"use client";

/**
 * Phase 4A "Record Your Speech": one simple recording flow per exercise.
 *
 *   Ready → Start Recording → Recording (indicator + elapsed time + Stop Recording)
 *         → Stop Recording → the saved recording is shown below with playback and Delete → Record Again
 *
 * - Audio stays in THIS browser (IndexedDB, `@/lib/voice-recordings`). It is never uploaded to the platform
 *   or sent to any other server. No speech-to-text, transcription or AI analysis.
 * - The microphone is requested only when Start Recording is pressed; every track is stopped as soon as
 *   recording ends (or the page is left).
 * - One recording is kept per exercise. A new take replaces the previous one only after it has been saved;
 *   if the new take fails, the previous recording is kept.
 */

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { AlertTriangle, Circle, HardDrive, Loader2, Mic, RotateCcw, Square, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { useMe } from "@/lib/hooks/use-me";
import { toast } from "@/lib/toast";
import { RecordingStorageError, indexedDbStore, newRecordingId, pickMimeType, type RecordingStore, type VoiceRecording } from "@/lib/voice-recordings";

export interface PracticeExercise {
  id: string;
  title: string;
}

/** Longest single take. Keeps one recording to a sensible size in browser storage. */
export const MAX_RECORDING_SECONDS = 10 * 60;

export const INSTRUCTION = "Click Start Recording and speak naturally. When you finish, click Stop Recording to listen to your recording.";

export const LOCAL_ONLY_NOTE = "Your recording is saved only in this browser on this device and is never uploaded. Clearing your browser data removes it.";

type Phase = "ready" | "starting" | "recording" | "saving";

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function micErrorMessage(err: unknown): string {
  const name = err instanceof DOMException || err instanceof Error ? err.name : "";
  if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") {
    return "Microphone access was blocked. To record, allow the microphone for this site in your browser's address bar or settings, then click Start Recording again.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") {
    return "No microphone was found. Connect a microphone or headset, then try again.";
  }
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
    return "Your microphone is being used by another app or could not be started. Close the other app and try again.";
  }
  return "Recording could not start. Check your microphone and try again.";
}

const noSubscription = () => () => {};

export function recordingSupported(): boolean {
  return typeof window !== "undefined" && typeof window.MediaRecorder === "function" && typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function";
}

function when(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** The saved recording: title, date and time, duration, the browser's audio player and Delete. */
function SavedRecording({ rec, disabled, onDelete }: { rec: VoiceRecording; disabled: boolean; onDelete: () => Promise<void> }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  // One object URL per recording, released when the recording changes or the page is left.
  useEffect(() => {
    const u = URL.createObjectURL(rec.blob);
    // The URL is created from an external object (the stored Blob); the player needs it in state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(u);
    setFailed(false);
    return () => URL.revokeObjectURL(u);
  }, [rec.blob]);

  return (
    <div className="mt-4 rounded-xl border border-primary/15 bg-surface-tint/50 p-4" aria-label="Your saved recording" role="group">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold break-words">{rec.title}</p>
          <p className="text-xs text-muted-foreground">
            <time dateTime={rec.createdAt}>{when(rec.createdAt)}</time> · Duration {formatClock(rec.duration)}
          </p>
        </div>
        <ConfirmDialog
          trigger={
            <Button type="button" size="sm" variant="ghost" disabled={disabled} aria-label={`Delete recording: ${rec.title}`}>
              <Trash2 aria-hidden="true" /> Delete
            </Button>
          }
          title="Delete this recording?"
          description="It is removed from this browser for good. This cannot be undone."
          confirmLabel="Delete recording"
          destructive
          onConfirm={onDelete}
        />
      </div>
      {url ? (
        <audio
          key={url}
          src={url}
          controls
          preload="metadata"
          aria-label={`Play your recording: ${rec.title}`}
          className="mt-3 w-full"
          onLoadedMetadata={(e) => {
            // Chrome reports no duration for MediaRecorder WebM files until the end is reached; seeking far
            // ahead once makes the player show the real length and a working progress bar.
            const a = e.currentTarget;
            if (!Number.isFinite(a.duration)) {
              const reset = () => {
                a.removeEventListener("timeupdate", reset);
                a.currentTime = 0;
              };
              a.addEventListener("timeupdate", reset);
              a.currentTime = 1e101;
            }
          }}
          onError={() => setFailed(true)}
        />
      ) : null}
      {failed ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          This browser cannot play the recording. Try Record Again, or use the latest Chrome, Edge, Firefox or Safari.
        </p>
      ) : null}
    </div>
  );
}

/** "Record Your Speech" for one exercise. */
export function VoiceRecorder({ exercise, store = indexedDbStore, maxSeconds = MAX_RECORDING_SECONDS }: { exercise: PracticeExercise; store?: RecordingStore; maxSeconds?: number }) {
  const id = useId();
  const me = useMe();
  const studentId = me.data?.id ?? null;
  const supported = useSyncExternalStore(noSubscription, recordingSupported, () => false);
  const [phase, setPhase] = useState<Phase>("ready");
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [saved, setSaved] = useState<VoiceRecording | null>(null);
  const [loaded, setLoaded] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef<number | null>(null);
  const tickRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  // The saved recording for this exercise (the newest, if an older browser state left more than one).
  useEffect(() => {
    if (!studentId) return;
    let live = true;
    store.list(studentId).then(
      (all) => {
        if (!live) return;
        const mine = all.filter((r) => r.exerciseId === exercise.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setSaved(mine[0] ?? null);
        setLoaded(true);
      },
      (err: unknown) => {
        if (!live) return;
        setLoaded(true);
        setError(err instanceof RecordingStorageError ? err.message : "Your recording could not be loaded from this browser.");
      },
    );
    return () => {
      live = false;
    };
  }, [store, studentId, exercise.id]);

  const seconds = () => (startedAtRef.current !== null ? (performance.now() - startedAtRef.current) / 1000 : 0);

  const stopTicking = () => {
    if (tickRef.current !== null) window.clearInterval(tickRef.current);
    tickRef.current = null;
  };

  const releaseMicrophone = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const stop = useCallback(() => {
    const rec = recorderRef.current;
    if (!rec || rec.state === "inactive") return;
    stopTicking();
    if (mountedRef.current) setPhase("saving");
    try {
      rec.stop();
    } catch {
      releaseMicrophone();
    }
  }, [releaseMicrophone]);

  // Leaving the page while recording: stop (what was recorded is still saved) and release the microphone.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopTicking();
      const rec = recorderRef.current;
      if (rec && rec.state !== "inactive") {
        try {
          rec.stop();
        } catch {
          // The tracks are stopped below either way.
        }
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, []);

  // Warn before closing or reloading the tab while recording.
  useEffect(() => {
    if (phase !== "recording") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [phase]);

  function fail(message: string) {
    releaseMicrophone();
    recorderRef.current = null;
    startedAtRef.current = null;
    stopTicking();
    if (!mountedRef.current) return;
    setPhase("ready");
    setError(message);
  }

  async function start() {
    // One recording session at a time.
    if (!supported || !studentId || phase !== "ready" || recorderRef.current || streamRef.current) return;
    setError(null);
    setPhase("starting");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      if (mountedRef.current) {
        setPhase("ready");
        setError(micErrorMessage(err));
      }
      return;
    }
    if (!mountedRef.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    streamRef.current = stream;
    const mimeType = pickMimeType((t) => window.MediaRecorder.isTypeSupported(t));
    let recorder: MediaRecorder;
    try {
      recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    } catch {
      fail("This browser cannot record audio in a supported format. Try the latest Chrome, Edge, Firefox or Safari.");
      return;
    }
    const startedAt = new Date();
    chunksRef.current = [];
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onerror = () => {
      if (mountedRef.current) setError("Recording stopped because of a problem with the microphone.");
      stop();
    };
    recorder.onstop = () => {
      const type = recorder.mimeType || mimeType || chunksRef.current[0]?.type || "audio/webm";
      const blob = new Blob(chunksRef.current, { type });
      const duration = Math.round(seconds() * 10) / 10;
      chunksRef.current = [];
      recorderRef.current = null;
      startedAtRef.current = null;
      releaseMicrophone();
      if (blob.size === 0 || duration < 0.5) {
        if (mountedRef.current) {
          setPhase("ready");
          setError("Nothing was recorded. Check your microphone and try again. Your previous recording, if any, is unchanged.");
        }
        return;
      }
      const recording: VoiceRecording = {
        recordingId: newRecordingId(),
        studentId,
        exerciseId: exercise.id,
        exerciseTitle: exercise.title,
        title: exercise.title,
        createdAt: startedAt.toISOString(),
        duration,
        mimeType: type,
        blob,
      };
      store.replace(recording).then(
        () => {
          if (!mountedRef.current) return;
          setSaved(recording);
          setPhase("ready");
          toast.success("Recording saved in this browser.");
        },
        (err: unknown) => {
          if (!mountedRef.current) return;
          setPhase("ready");
          setError(`${err instanceof RecordingStorageError ? err.message : "The recording could not be saved in this browser."} Your previous recording, if any, is unchanged.`);
        },
      );
    };
    // A microphone that is unplugged or switched off ends the take; what was recorded is kept.
    stream.getAudioTracks().forEach((t) =>
      t.addEventListener("ended", () => {
        if (recorderRef.current === recorder && recorder.state !== "inactive") {
          if (mountedRef.current) setError("The microphone stopped, so recording ended.");
          stop();
        }
      }),
    );
    try {
      recorder.start(1000);
    } catch {
      fail("Recording could not start. Check your microphone and try again.");
      return;
    }
    recorderRef.current = recorder;
    startedAtRef.current = performance.now();
    setElapsed(0);
    setPhase("recording");
    stopTicking();
    tickRef.current = window.setInterval(() => {
      const s = seconds();
      setElapsed(s);
      if (s >= maxSeconds) {
        setError(`Recording stopped at the ${formatClock(maxSeconds)} limit.`);
        stop();
      }
    }, 250);
  }

  async function remove(rec: VoiceRecording) {
    if (!studentId) return;
    try {
      await store.remove(studentId, rec.recordingId);
      setSaved(null);
      toast.success("Recording deleted.");
    } catch (err) {
      toast.error(err instanceof RecordingStorageError ? err.message : "The recording could not be deleted. Try again.");
    }
  }

  const busy = phase !== "ready";

  return (
    <section data-voice-recorder="" aria-labelledby={`${id}-heading`} className="rounded-2xl border border-primary/15 bg-white p-5 shadow-card">
      <h3 id={`${id}-heading`} className="flex items-center gap-1.5 text-sm font-semibold text-primary">
        <Mic aria-hidden="true" className="size-4" /> Record Your Speech
      </h3>
      <p className="mt-2 text-sm text-muted-foreground">{INSTRUCTION}</p>

      {!supported ? (
        <p role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-bg px-3 py-2 text-sm">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
          This browser does not support voice recording. Use the latest Chrome, Edge, Firefox or Safari. You can still practise with the timer.
        </p>
      ) : (
        <div className="mt-4" aria-live="polite">
          {phase === "recording" || phase === "saving" ? (
            <div className="flex flex-wrap items-center gap-3">
              <span role="status" className="inline-flex items-center gap-2 rounded-full border border-danger/30 bg-danger/10 px-3 py-1 text-sm font-semibold text-danger">
                {phase === "recording" ? <Circle aria-hidden="true" className="size-3 animate-pulse fill-current" /> : <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />}
                {phase === "recording" ? "Recording" : "Saving"}
                <span className="tabular-nums" aria-label={`Elapsed time ${formatClock(elapsed)}`}>
                  {formatClock(elapsed)}
                </span>
              </span>
              <Button type="button" variant="destructive" onClick={stop} disabled={phase === "saving"}>
                <Square aria-hidden="true" /> Stop Recording
              </Button>
            </div>
          ) : (
            <Button type="button" onClick={() => void start()} disabled={!studentId || phase === "starting" || !loaded}>
              {phase === "starting" ? <Loader2 aria-hidden="true" className="animate-spin" /> : saved ? <RotateCcw aria-hidden="true" /> : <Mic aria-hidden="true" />}
              {saved ? "Record Again" : "Start Recording"}
            </Button>
          )}
        </div>
      )}

      {error ? (
        <p role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-bg px-3 py-2 text-sm">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
          {error}
        </p>
      ) : null}

      {saved ? <SavedRecording rec={saved} disabled={busy} onDelete={() => remove(saved)} /> : null}

      <p className="mt-3 flex items-start gap-1.5 text-xs text-muted-foreground">
        <HardDrive aria-hidden="true" className="mt-px size-3.5 shrink-0 text-primary" /> {LOCAL_ONLY_NOTE}
      </p>
    </section>
  );
}
