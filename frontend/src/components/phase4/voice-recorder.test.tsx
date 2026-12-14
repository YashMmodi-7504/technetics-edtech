import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RecordingStorageError, pickMimeType, type RecordingStore, type VoiceRecording } from "@/lib/voice-recordings";
import { INSTRUCTION, LOCAL_ONLY_NOTE, VoiceRecorder } from "./voice-recorder";

vi.mock("@/lib/hooks/use-me", () => ({ useMe: () => ({ data: { id: "student-1" } }) }));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn(), dismiss: vi.fn() } }));

const EXERCISE = { id: "introduction", title: "My introduction" };

/** In-memory store with the same replace rule as IndexedDB: add, then remove the older ones, all or nothing. */
function memoryStore(seed: VoiceRecording[] = []) {
  const rows = [...seed];
  const store: RecordingStore & { rows: VoiceRecording[]; failReplace?: Error } = {
    rows,
    list: vi.fn(async (sid: string) => rows.filter((r) => r.studentId === sid)),
    replace: vi.fn(async (r: VoiceRecording) => {
      if (store.failReplace) throw store.failReplace;
      for (let i = rows.length - 1; i >= 0; i--) if (rows[i].studentId === r.studentId && rows[i].exerciseId === r.exerciseId) rows.splice(i, 1);
      rows.push(r);
    }),
    remove: vi.fn(async (sid: string, id: string) => {
      const i = rows.findIndex((r) => r.recordingId === id && r.studentId === sid);
      if (i >= 0) rows.splice(i, 1);
    }),
  };
  return store;
}

const saved = (patch: Partial<VoiceRecording> = {}): VoiceRecording => ({
  recordingId: "old-1",
  studentId: "student-1",
  exerciseId: "introduction",
  exerciseTitle: "My introduction",
  title: "My introduction",
  createdAt: "2026-12-01T09:00:00.000Z",
  duration: 31,
  mimeType: "audio/webm",
  blob: new Blob(["old"], { type: "audio/webm" }),
  ...patch,
});

let clock = 0;
const recorders: FakeRecorder[] = [];
let tracks: { stop: ReturnType<typeof vi.fn>; addEventListener: ReturnType<typeof vi.fn> }[] = [];
let supportedTypes = ["audio/webm;codecs=opus"];

class FakeRecorder {
  static isTypeSupported = (t: string) => supportedTypes.includes(t);
  state: "inactive" | "recording" = "inactive";
  mimeType: string;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(
    readonly stream: unknown,
    readonly options?: { mimeType?: string },
  ) {
    this.mimeType = options?.mimeType ?? "audio/webm";
    recorders.push(this);
  }
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["audio-bytes"], { type: this.mimeType }) });
    this.onstop?.();
  }
}

const getUserMedia = vi.fn();

beforeEach(() => {
  clock = 0;
  recorders.length = 0;
  tracks = [];
  supportedTypes = ["audio/webm;codecs=opus"];
  getUserMedia.mockReset();
  getUserMedia.mockImplementation(async () => {
    const track = { stop: vi.fn(), addEventListener: vi.fn() };
    tracks.push(track);
    return { getTracks: () => [track], getAudioTracks: () => [track] };
  });
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("no network in recorder tests"))));
  URL.createObjectURL = vi.fn(() => "blob:local-recording");
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** The record button, once it can be used: it stays disabled until the saved recordings have loaded. */
async function recordButton() {
  const button = await screen.findByRole("button", { name: /^(Start Recording|Record Again)$/ });
  await waitFor(() => expect(button).toBeEnabled());
  return button;
}

async function record(seconds: number) {
  fireEvent.click(await recordButton());
  await screen.findByRole("button", { name: "Stop Recording" });
  clock += seconds * 1000;
  fireEvent.click(screen.getByRole("button", { name: "Stop Recording" }));
}

describe("Record Your Speech (one simple flow, browser only)", () => {
  it("Ready: title, instruction, local-only note and a single Start Recording button; no microphone yet", async () => {
    render(<VoiceRecorder exercise={EXERCISE} store={memoryStore()} />);
    expect(screen.getByRole("heading", { name: "Record Your Speech" })).toBeInTheDocument();
    expect(screen.getByText(INSTRUCTION)).toBeInTheDocument();
    expect(screen.getByText(LOCAL_ONLY_NOTE)).toBeInTheDocument();
    await recordButton();
    expect(screen.getAllByRole("button").map((b) => b.textContent?.trim())).toEqual(["Start Recording"]);
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("Recording: indicator, elapsed time and only Stop Recording (no pause, resume or other controls)", async () => {
    render(<VoiceRecorder exercise={EXERCISE} store={memoryStore()} />);
    fireEvent.click(await recordButton());
    await screen.findByRole("button", { name: "Stop Recording" });
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(screen.getByRole("status")).toHaveTextContent(/Recording\s*0:00/);
    expect(screen.getAllByRole("button").map((b) => b.textContent?.trim())).toEqual(["Stop Recording"]);
    expect(screen.queryByRole("button", { name: /pause|resume/i })).not.toBeInTheDocument();
  });

  it("Stop: stops every microphone track, saves with full metadata and shows the recording below with playback", async () => {
    const store = memoryStore();
    render(<VoiceRecorder exercise={EXERCISE} store={store} />);
    fireEvent.click(await recordButton());
    await screen.findByRole("button", { name: "Stop Recording" });
    clock = 12_400;
    fireEvent.click(screen.getByRole("button", { name: "Stop Recording" }));
    const group = await screen.findByRole("group", { name: "Your saved recording" });
    expect(tracks[0].stop).toHaveBeenCalled();
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]).toMatchObject({ studentId: "student-1", exerciseId: "introduction", title: "My introduction", duration: 12.4, mimeType: "audio/webm;codecs=opus" });
    expect(store.rows[0].blob.size).toBeGreaterThan(0);
    expect(within(group).getByText("My introduction")).toBeInTheDocument();
    expect(within(group).getByText(/Duration 0:12/)).toBeInTheDocument();
    const audio = within(group).getByLabelText("Play your recording: My introduction");
    expect(audio.tagName).toBe("AUDIO");
    expect(audio).toHaveAttribute("controls");
    expect(audio).toHaveAttribute("src", "blob:local-recording");
    expect(within(group).getByRole("button", { name: /Delete recording/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Record Again" })).toBeInTheDocument();
    expect(screen.getAllByRole("group", { name: "Your saved recording" })).toHaveLength(1);
  });

  it("Record Again replaces the previous recording only after the new one is saved; still one recording shown", async () => {
    const store = memoryStore([saved()]);
    render(<VoiceRecorder exercise={EXERCISE} store={store} />);
    expect(await screen.findByRole("button", { name: "Record Again" })).toBeInTheDocument();
    await record(5);
    await waitFor(() => expect(store.rows.map((r) => r.recordingId)).not.toContain("old-1"));
    expect(store.rows).toHaveLength(1);
    expect(await screen.findByText(/Duration 0:05/)).toBeInTheDocument();
    expect(screen.getAllByRole("group", { name: "Your saved recording" })).toHaveLength(1);
  });

  it("a failed save keeps the previous recording", async () => {
    const store = memoryStore([saved()]);
    store.failReplace = new RecordingStorageError("There is not enough storage space in this browser. Delete some older recordings and try again.", "quota");
    render(<VoiceRecorder exercise={EXERCISE} store={store} />);
    await record(4);
    expect(await screen.findByRole("alert")).toHaveTextContent(/not enough storage space.*previous recording, if any, is unchanged/);
    expect(store.rows.map((r) => r.recordingId)).toEqual(["old-1"]);
    expect(screen.getByText(/Duration 0:31/)).toBeInTheDocument();
    expect(tracks[0].stop).toHaveBeenCalled();
  });

  it("an empty recording is not saved and the previous one is kept", async () => {
    const store = memoryStore([saved()]);
    render(<VoiceRecorder exercise={EXERCISE} store={store} />);
    await record(0.1);
    expect(await screen.findByRole("alert")).toHaveTextContent(/Nothing was recorded/);
    expect(store.rows.map((r) => r.recordingId)).toEqual(["old-1"]);
  });

  it("a double click starts only one microphone stream", async () => {
    let resolve: (v: unknown) => void = () => {};
    getUserMedia.mockImplementation(() => new Promise((r) => (resolve = r)));
    render(<VoiceRecorder exercise={EXERCISE} store={memoryStore()} />);
    const start = await recordButton();
    fireEvent.click(start);
    fireEvent.click(start);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    const track = { stop: vi.fn(), addEventListener: vi.fn() };
    await act(async () => resolve({ getTracks: () => [track], getAudioTracks: () => [track] }));
    expect(recorders).toHaveLength(1);
  });

  it("permission denied, no microphone and a busy microphone each explain what to do", async () => {
    getUserMedia
      .mockRejectedValueOnce(new DOMException("denied", "NotAllowedError"))
      .mockRejectedValueOnce(new DOMException("none", "NotFoundError"))
      .mockRejectedValueOnce(new DOMException("busy", "NotReadableError"));
    render(<VoiceRecorder exercise={EXERCISE} store={memoryStore()} />);
    fireEvent.click(await recordButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(/Microphone access was blocked/);
    fireEvent.click(await recordButton());
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/No microphone was found/));
    fireEvent.click(await recordButton());
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/being used by another app/));
  });

  it("recorder errors stop the take and release the microphone", async () => {
    const store = memoryStore();
    render(<VoiceRecorder exercise={EXERCISE} store={store} />);
    fireEvent.click(await recordButton());
    await screen.findByRole("button", { name: "Stop Recording" });
    clock = 3000;
    act(() => recorders[0].onerror?.());
    expect(await screen.findByRole("alert")).toHaveTextContent(/problem with the microphone/);
    expect(tracks[0].stop).toHaveBeenCalled();
  });

  it("unsupported browser: explains it and offers no recording", () => {
    vi.stubGlobal("MediaRecorder", undefined);
    render(<VoiceRecorder exercise={EXERCISE} store={memoryStore()} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/does not support voice recording/);
    expect(screen.queryByRole("button", { name: "Start Recording" })).not.toBeInTheDocument();
  });

  it("a recorder that rejects every preferred format uses the browser's own; an unusable format is explained", async () => {
    supportedTypes = [];
    const store = memoryStore();
    render(<VoiceRecorder exercise={EXERCISE} store={store} />);
    await record(3);
    await waitFor(() => expect(store.rows).toHaveLength(1));
    expect(recorders[0].options).toBeUndefined();
    expect(pickMimeType((t) => t === "audio/mp4")).toBe("audio/mp4");
    expect(pickMimeType(() => false)).toBeUndefined();
  });

  it("an IndexedDB read failure is explained", async () => {
    const store = memoryStore();
    store.list = vi.fn(async () => {
      throw new RecordingStorageError("Your browser could not save or read recordings.", "failed");
    });
    render(<VoiceRecorder exercise={EXERCISE} store={store} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not save or read recordings/);
  });

  it("a playback error is shown", async () => {
    render(<VoiceRecorder exercise={EXERCISE} store={memoryStore([saved()])} />);
    const audio = await screen.findByLabelText("Play your recording: My introduction");
    fireEvent.error(audio);
    expect(await screen.findByRole("alert")).toHaveTextContent(/cannot play the recording/);
  });

  it("only the signed-in student's recording for this exercise is shown", async () => {
    render(
      <VoiceRecorder
        exercise={EXERCISE}
        store={memoryStore([saved({ recordingId: "other", studentId: "student-2", duration: 99 }), saved({ recordingId: "speak", exerciseId: "speaking", duration: 77 })])}
      />,
    );
    expect(await screen.findByRole("button", { name: "Start Recording" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Your saved recording" })).not.toBeInTheDocument();
  });

  it("delete asks for confirmation, then returns to Start Recording", async () => {
    const store = memoryStore([saved()]);
    render(<VoiceRecorder exercise={EXERCISE} store={store} />);
    fireEvent.click(await screen.findByRole("button", { name: /Delete recording/ }));
    const dialog = await screen.findByRole("alertdialog");
    expect(store.remove).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete recording" }));
    await waitFor(() => expect(store.rows).toEqual([]));
    expect(await screen.findByRole("button", { name: "Start Recording" })).toBeInTheDocument();
  });

  it("leaving the page while recording releases the microphone and keeps what was recorded", async () => {
    const store = memoryStore();
    const { unmount } = render(<VoiceRecorder exercise={EXERCISE} store={store} />);
    fireEvent.click(await recordButton());
    await screen.findByRole("button", { name: "Stop Recording" });
    clock = 9000;
    unmount();
    expect(tracks[0].stop).toHaveBeenCalled();
    await waitFor(() => expect(store.rows).toHaveLength(1));
    expect(store.rows[0].duration).toBe(9);
  });

  it("sends nothing to any server", async () => {
    const store = memoryStore();
    render(<VoiceRecorder exercise={EXERCISE} store={store} />);
    await record(3);
    await waitFor(() => expect(store.rows).toHaveLength(1));
    expect(fetch).not.toHaveBeenCalled();
  });
});
