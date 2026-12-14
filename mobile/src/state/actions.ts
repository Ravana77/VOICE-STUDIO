// Library actions that touch both the database and files, with the checks a user would expect.
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { LIMITS } from "../../../shared/src/languages";
import type { Db } from "../db/db";
import * as repo from "../db/repo";
import { ensureSpace, extensionOf, sampleName, wavSeconds, type FileStore } from "../files/store";
import { buildPackage, readPackage } from "../files/vsvoice";

export interface PickedAudio { uri: string; name: string; mimeType?: string | null; size?: number | null; seconds?: number | null }

/** Copies the recording or chosen file into the library and adds the voice. */
export async function addVoice(db: Db, files: FileStore, id: string, input: repo.VoiceInput & { consent: boolean }, audio: PickedAudio) {
  if (!input.consent) throw new repo.Invalid("Please confirm you're allowed to use this voice.");
  if (!input.name.trim()) throw new repo.Invalid("Please give the voice a name.");
  const ext = extensionOf(audio.name, audio.mimeType);
  if (!ext) throw new repo.Invalid("That file isn't a sound file Voice Studio can use. Try WAV, MP3, M4A, FLAC or OGG.");
  if (audio.size && audio.size > LIMITS.maxSampleBytes) throw new repo.Invalid("That file is larger than 50 MB. Use a shorter sample.");
  if (audio.seconds != null && audio.seconds < LIMITS.minSampleSeconds) {
    throw new repo.Invalid(`The sample is only ${audio.seconds.toFixed(1)} seconds. Record at least ${LIMITS.minSampleSeconds} seconds; 5 to 12 is best.`);
  }
  ensureSpace(files, audio.size ?? 5_000_000);
  const name = sampleName(id, ext);
  const bytes = await files.importFrom(audio.uri, name);
  let seconds = audio.seconds ?? null;
  if (seconds == null && ext === "wav") seconds = wavSeconds((await files.read(name)).subarray(0, 4096 + 44)) ?? null;
  try {
    return await repo.createVoice(db, id, input, { file: name, seconds, bytes });
  } catch (e) {
    await files.remove(name);
    throw e;
  }
}

export async function replaceSample(db: Db, files: FileStore, voiceId: string, audio: PickedAudio) {
  const ext = extensionOf(audio.name, audio.mimeType);
  if (!ext) throw new repo.Invalid("That file isn't a sound file Voice Studio can use.");
  if (audio.seconds != null && audio.seconds < LIMITS.minSampleSeconds) throw new repo.Invalid(`Record at least ${LIMITS.minSampleSeconds} seconds.`);
  const old = (await repo.getVoice(db, voiceId)).sample_file;
  const name = sampleName(voiceId, ext).replace("/sample.", `/sample-${Date.now()}.`);
  const bytes = await files.importFrom(audio.uri, name);
  await repo.replaceVoiceSample(db, voiceId, { file: name, seconds: audio.seconds ?? null, bytes });
  if (old && old !== name) await files.remove(old);
}

/** Adds a voice from a .vsvoice file (from the computer or another phone). */
export async function importVoiceFile(db: Db, files: FileStore, id: string, uri: string, consent: boolean) {
  if (!consent) throw new repo.Invalid("Please confirm you're allowed to use this voice.");
  const data = await new File(uri).bytes();
  const pkg = readPackage(data);
  ensureSpace(files, pkg.sample.length);
  const name = sampleName(id, pkg.sampleExt);
  await files.write(name, pkg.sample);
  return repo.createVoice(db, id, { ...pkg.text, consent: true }, {
    file: name, seconds: pkg.sampleExt === "wav" ? wavSeconds(pkg.sample) : null, bytes: pkg.sample.length,
  });
}

function safeFileName(name: string) {
  return name.replace(/[^\p{L}\p{N} _.-]+/gu, "").trim().slice(0, 60) || "voice";
}

async function share(file: File, mimeType: string, title: string) {
  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing isn't available on this device.");
  try {
    await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: title, UTI: mimeType === "application/zip" ? "public.zip-archive" : "public.audio" });
  } finally {
    // The share sheet has its own copy by now; don't leave exports lying around in the cache.
    setTimeout(() => file.exists && file.delete(), 60_000);
  }
}

/** Saves the voice as a .vsvoice file and opens the share sheet (save to Files, Drive, send to the computer…). */
export async function exportVoice(db: Db, files: FileStore, voiceId: string) {
  const v = await repo.getVoice(db, voiceId);
  if (!v.sample_file) throw new repo.Invalid("This voice has no sample to export.");
  const sample = await files.read(v.sample_file);
  const ext = v.sample_file.split(".").pop() ?? "wav";
  const pkg = buildPackage(v, ext, sample, "Voice Studio mobile");
  const out = new File(Paths.cache, `${safeFileName(v.name)}.vsvoice`);
  if (out.exists) out.delete();
  out.create();
  await out.write(pkg);
  await share(out, "application/zip", `Share ${v.name}`);
}

export async function shareClip(files: FileStore, clip: repo.Clip) {
  if (!clip.file || !files.exists(clip.file)) throw new Error("This clip's audio isn't on the phone.");
  const out = new File(Paths.cache, `${safeFileName(clip.title || clip.text)}.${clip.format}`);
  if (out.exists) out.delete();
  out.create();
  await out.write(await files.read(clip.file));
  await share(out, clip.format === "mp3" ? "audio/mpeg" : "audio/wav", "Share clip");
}

export async function removeFiles(files: FileStore, names: (string | null)[]) {
  for (const n of names) if (n) await files.remove(n);
}
