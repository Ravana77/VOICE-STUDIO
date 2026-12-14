// Where the phone keeps voice samples and clips. Paths in the database are relative to the app's
// private documents folder, so they survive app updates. Other apps can't read this folder.

export interface FileStore {
  write(name: string, data: Uint8Array): Promise<void>;
  read(name: string): Promise<Uint8Array>;
  /** Copies a file the user picked (or the recorder made) into the store. Returns its size. */
  importFrom(uri: string, name: string): Promise<number>;
  remove(name: string): Promise<void>;
  exists(name: string): boolean;
  uri(name: string): string;
  size(name: string): number;
  freeBytes(): number;
}

/** Leave this much space free so the phone itself keeps working. */
export const RESERVE_BYTES = 200 * 1024 * 1024;

export class StorageFull extends Error {
  constructor() {
    super("Your phone is almost out of storage. Free up some space and try again.");
  }
}

export function ensureSpace(store: FileStore, needed: number) {
  const free = store.freeBytes();
  if (free > 0 && free - needed < RESERVE_BYTES) throw new StorageFull();
}

export const sampleName = (voiceId: string, ext: string) => `voices/${voiceId}/sample.${ext.replace(/^\./, "").toLowerCase()}`;
export const clipName = (clipId: string, format: string) => `clips/${clipId}.${format}`;

export const AUDIO_EXTENSIONS = ["wav", "mp3", "m4a", "aac", "flac", "ogg", "webm", "opus", "caf", "3gp"];

export function extensionOf(name: string, mime?: string | null): string | null {
  const m = /\.([a-z0-9]+)$/i.exec(name);
  const ext = m?.[1].toLowerCase();
  if (ext && AUDIO_EXTENSIONS.includes(ext)) return ext === "opus" ? "ogg" : ext;
  const byMime: Record<string, string> = {
    "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/x-m4a": "m4a",
    "audio/aac": "aac", "audio/flac": "flac", "audio/ogg": "ogg", "audio/webm": "webm", "audio/3gpp": "3gp",
  };
  return (mime && byMime[mime.toLowerCase()]) || null;
}

export function mimeOf(ext: string): string {
  const map: Record<string, string> = {
    wav: "audio/wav", mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac", ogg: "audio/ogg",
    webm: "audio/webm", caf: "audio/x-caf", "3gp": "audio/3gpp",
  };
  return map[ext] ?? "application/octet-stream";
}

/** Reads the length of a PCM WAV from its header; null for anything else. */
export function wavSeconds(data: Uint8Array): number | null {
  if (data.length < 44) return null;
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const tag = (o: number) => String.fromCharCode(data[o], data[o + 1], data[o + 2], data[o + 3]);
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
  let off = 12;
  let byteRate = 0;
  while (off + 8 <= data.length) {
    const id = tag(off);
    const size = dv.getUint32(off + 4, true);
    if (id === "fmt ") byteRate = dv.getUint32(off + 16, true);
    if (id === "data") {
      const dataBytes = Math.min(size, data.length - off - 8);
      return byteRate ? dataBytes / byteRate : null;
    }
    off += 8 + size + (size % 2);
  }
  return null;
}
