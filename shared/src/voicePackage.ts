// The .vsvoice format: one voice profile in a zip (manifest.json + sample.<ext>).
// Mirrors backend/voice_studio/voice_package.py; both apps read and write it.

export const PACKAGE_FORMAT = "voice-studio-voice";
export const PACKAGE_VERSION = 1;
export const MAX_PACKAGE_BYTES = 60 * 1024 * 1024;
export const SAMPLE_NAME = /^sample\.(wav|mp3|m4a|aac|flac|ogg|webm|opus|caf|3gp)$/;
export const TEXT_LIMITS = {
  name: 80, language: 8, accent: 60, gender_label: 40, description: 500, ref_text: 1000,
  consent_confirmed_at: 40, created_at: 40,
} as const;

export type ManifestText = { -readonly [K in keyof typeof TEXT_LIMITS]: string };
export interface Manifest extends ManifestText {
  format: typeof PACKAGE_FORMAT;
  version: number;
  sample: string;
  exported_by: string;
}

export class PackageError extends Error {}

export function buildManifest(voice: Partial<ManifestText>, sampleExt: string, exportedBy: string): Manifest {
  const ext = sampleExt.replace(/^\./, "").toLowerCase();
  const sample = `sample.${ext}`;
  if (!SAMPLE_NAME.test(sample)) throw new PackageError(`Voice Studio can't package .${ext} audio.`);
  const text = Object.fromEntries(
    (Object.keys(TEXT_LIMITS) as (keyof ManifestText)[]).map((k) => [k, String(voice[k] ?? "")]),
  ) as ManifestText;
  return { format: PACKAGE_FORMAT, version: PACKAGE_VERSION, sample, exported_by: exportedBy, ...text };
}

/** Checks a parsed manifest and the zip's file names. Returns the cleaned manifest text. */
export function checkManifest(raw: unknown, fileNames: string[]): { text: ManifestText; sample: string } {
  if (typeof raw !== "object" || raw === null || (raw as { format?: unknown }).format !== PACKAGE_FORMAT) {
    throw new PackageError("This isn't a Voice Studio voice file.");
  }
  const m = raw as Record<string, unknown>;
  if (typeof m.version !== "number" || !Number.isInteger(m.version) || m.version > PACKAGE_VERSION) {
    throw new PackageError("This voice file was made by a newer Voice Studio. Please update this app.");
  }
  const sample = String(m.sample ?? "");
  if (!SAMPLE_NAME.test(sample) || !fileNames.includes(sample)) {
    throw new PackageError("This voice file has no usable voice sample.");
  }
  const text = {} as ManifestText;
  for (const [key, limit] of Object.entries(TEXT_LIMITS) as [keyof ManifestText, number][]) {
    const value = m[key];
    text[key] = (typeof value === "string" ? value : "").trim().slice(0, limit);
  }
  if (!text.name) throw new PackageError("This voice file has no name.");
  return { text, sample };
}
