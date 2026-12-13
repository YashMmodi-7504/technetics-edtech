/**
 * Phase 4A voice practice recordings, stored ONLY in this browser (IndexedDB).
 *
 * Audio is never uploaded: nothing here calls the platform API or any other server. Recordings survive a
 * refresh, navigation, signing out and in, and closing the browser, but they are lost if the student
 * clears this site's browser data or uses another browser or device. Each record carries the student's
 * id, so a shared browser only lists the signed-in student's own recordings.
 */

export interface VoiceRecording {
  recordingId: string;
  studentId: string;
  exerciseId: string;
  /** Exercise name at the time of recording. */
  exerciseTitle: string;
  /** Display name, e.g. "60-second introduction · 13 Dec 2026, 15:42". */
  title: string;
  /** ISO 8601 timestamp. */
  createdAt: string;
  /** Length in seconds, measured while recording (MediaRecorder files often carry no duration). */
  duration: number;
  mimeType: string;
  blob: Blob;
}

export type RecordingMeta = Omit<VoiceRecording, "blob">;

/** Storage used by the recorder. The default is IndexedDB; tests pass an in-memory store. */
export interface RecordingStore {
  list(studentId: string): Promise<VoiceRecording[]>;
  /**
   * Saves `recording` and, in the same transaction, deletes the student's earlier recordings for that
   * exercise. If saving fails, nothing is deleted.
   */
  replace(recording: VoiceRecording): Promise<void>;
  remove(studentId: string, recordingId: string): Promise<void>;
}

export class RecordingStorageError extends Error {
  constructor(
    message: string,
    readonly kind: "unavailable" | "quota" | "failed",
  ) {
    super(message);
    this.name = "RecordingStorageError";
  }
}

const DB_NAME = "technetics-voice-practice";
const DB_VERSION = 1;
const STORE = "recordings";

function storageError(err: unknown): RecordingStorageError {
  const name = err instanceof DOMException || err instanceof Error ? err.name : "";
  if (name === "QuotaExceededError") {
    return new RecordingStorageError("There is not enough storage space in this browser. Delete some older recordings and try again.", "quota");
  }
  return new RecordingStorageError("Your browser could not save or read recordings. Check that site storage is allowed and you are not in a private window, then try again.", "failed");
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new RecordingStorageError("This browser cannot store recordings.", "unavailable"));
      return;
    }
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      reject(storageError(err));
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: "recordingId" });
        store.createIndex("studentId", "studentId", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(storageError(req.error));
    req.onblocked = () => reject(new RecordingStorageError("Close other tabs of this site and try again.", "failed"));
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest | null, pick: (req: IDBRequest | null) => T): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(pick(req));
      tx.onerror = () => reject(storageError(tx.error));
      tx.onabort = () => reject(storageError(tx.error));
    });
  } finally {
    db.close();
  }
}

export const indexedDbStore: RecordingStore = {
  list: (studentId) =>
    withStore(
      "readonly",
      (s) => s.index("studentId").getAll(IDBKeyRange.only(studentId)),
      (req) => ((req?.result as VoiceRecording[] | undefined) ?? []).filter((r) => r.studentId === studentId),
    ),
  replace: async (recording) => {
    const db = await openDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        const store = tx.objectStore(STORE);
        const add = store.add(recording);
        add.onsuccess = () => {
          const mine = store.index("studentId").getAll(IDBKeyRange.only(recording.studentId));
          mine.onsuccess = () => {
            for (const old of mine.result as VoiceRecording[]) {
              if (old.exerciseId === recording.exerciseId && old.recordingId !== recording.recordingId) store.delete(old.recordingId);
            }
          };
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(storageError(tx.error));
        tx.onabort = () => reject(storageError(tx.error));
      });
    } finally {
      db.close();
    }
  },
  remove: async (studentId, recordingId) => {
    const db = await openDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        const store = tx.objectStore(STORE);
        const get = store.get(recordingId);
        // Only the signed-in student's own recording can be deleted.
        get.onsuccess = () => {
          if ((get.result as VoiceRecording | undefined)?.studentId === studentId) store.delete(recordingId);
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(storageError(tx.error));
        tx.onabort = () => reject(storageError(tx.error));
      });
    } finally {
      db.close();
    }
  },
};

/** Audio formats to try, best first. The browser's own choice is used when none is reported as supported. */
export const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4", "audio/aac"] as const;

export function pickMimeType(isSupported: (type: string) => boolean): string | undefined {
  for (const type of MIME_CANDIDATES) {
    try {
      if (isSupported(type)) return type;
    } catch {
      // Some browsers throw for unknown types; try the next one.
    }
  }
  return undefined;
}

export function newRecordingId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
