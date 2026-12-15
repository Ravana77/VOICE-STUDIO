// Sends queued clips to the linked computer, follows them while they're made and brings the audio
// back to the phone. Safe to run again at any time: every step is recorded in the database first,
// so closing the app, losing Wi-Fi or turning the computer off only pauses the work.
import type { EngineInfo, Generation, Voice } from "../../../shared/src/types";
import type { Db } from "../db/db";
import * as repo from "../db/repo";
import { clipName, ensureSpace, mimeOf, wavSeconds, type FileStore } from "../files/store";
import { readPackage } from "../files/vsvoice";
import { LinkError, type LinkClient } from "./client";

export interface QueueContext {
  db: Db;
  files: FileStore;
  client: LinkClient;
  computerId: string;
  newId: () => string;
}

export interface QueueResult { sent: number; finished: number; failed: number; reachable: boolean; problem: string | null }

const STOPPED_ON_COMPUTER: Record<string, string> = {
  cancelled: "This clip was stopped on the computer.",
  interrupted: "Voice Studio on the computer closed before this clip was finished. Make it again to retry.",
};

/** Makes sure the computer has this voice, uploading the sample once. Returns the computer's voice id. */
export async function ensureVoiceOnComputer(ctx: QueueContext, voiceId: string): Promise<string> {
  const known = await repo.getRemoteVoice(ctx.db, voiceId, ctx.computerId);
  if (known) {
    try {
      await ctx.client.json<Voice>("GET", `/api/voices/${known}`);
      return known;
    } catch (e) {
      if (!(e instanceof LinkError && e.status === 404)) throw e;
      await repo.setRemoteVoice(ctx.db, voiceId, ctx.computerId, null); // deleted on the computer; send it again
    }
  }
  const voice = await repo.getVoice(ctx.db, voiceId);
  if (!voice.sample_file) throw new repo.Invalid("This voice has no sample yet.");
  const ext = voice.sample_file.split(".").pop() ?? "wav";
  const data = await ctx.files.read(voice.sample_file);
  const created = await ctx.client.json<Voice>("POST", "/api/voices", undefined, {
    fields: {
      name: voice.name,
      consent: "true", // confirmed on the phone when the voice was added (consent_confirmed_at)
      language: voice.language,
      accent: voice.accent,
      gender_label: voice.gender_label,
      description: voice.description,
      ref_text: voice.ref_text,
      request_id: voiceRequestId(voice, ctx.computerId),
    },
    fileField: "file",
    filename: `sample.${ext}`,
    mime: mimeOf(ext),
    data,
  }, 120000);
  await repo.setRemoteVoice(ctx.db, voiceId, ctx.computerId, created.id);
  return created.id;
}

/** Short, stable hash (FNV-1a) used to build request ids. */
function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** The same voice, sample and words always give the same id, so a resend after a lost answer
 *  returns the voice the computer already made instead of adding it twice. */
export function voiceRequestId(voice: { id: string; sample_file: string | null; ref_text: string }, computerId: string): string {
  return `v${voice.id.slice(0, 24)}-${fnv(`${voice.sample_file}|${voice.ref_text}|${computerId}`)}`;
}

/** The clip's current status, or null if it was deleted meanwhile. */
async function statusOf(db: Db, id: string): Promise<repo.ClipStatus | null> {
  const row = await db.get<{ status: repo.ClipStatus }>("SELECT status FROM clips WHERE id = ?", [id]);
  return row?.status ?? null;
}

function problemOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export async function processQueue(ctx: QueueContext): Promise<QueueResult> {
  const result: QueueResult = { sent: 0, finished: 0, failed: 0, reachable: true, problem: null };
  const stop = (e: unknown) => {
    result.reachable = !(e instanceof LinkError && (e.kind === "unreachable" || e.kind === "refused" || e.kind === "clock"));
    result.problem = problemOf(e);
  };

  // 1. Send waiting clips, oldest first.
  const waiting = (await repo.listClips(ctx.db, { status: ["waiting"] })).reverse();
  for (const clip of waiting) {
    if ((await statusOf(ctx.db, clip.id)) !== "waiting") continue; // stopped or deleted meanwhile
    await repo.updateClip(ctx.db, clip.id, { status: "sending", error: null });
    try {
      if (!clip.voice_id) throw new repo.Invalid("The voice for this clip was deleted.");
      const remoteVoice = await ensureVoiceOnComputer(ctx, clip.voice_id);
      const gen = await ctx.client.json<Generation>("POST", "/api/generations", {
        voice_id: remoteVoice, text: clip.text, language: clip.language, engine_id: clip.engine_id, settings: clip.settings,
        request_id: `phone-clip-${clip.id.slice(0, 48)}`, // a resend after a lost answer returns this clip instead of making it twice
      });
      if ((await statusOf(ctx.db, clip.id)) === "cancelled") {
        // Stopped on the phone while it was being sent: stop it on the computer too.
        await ctx.client.json("POST", `/api/generations/${gen.id}/cancel`).catch(() => undefined);
        continue;
      }
      await repo.updateClip(ctx.db, clip.id, { status: "making", remote_id: gen.id, computer_id: ctx.computerId, progress: gen.progress ?? 0 });
      result.sent++;
    } catch (e) {
      if (e instanceof LinkError && e.kind !== "api") {
        await repo.updateClip(ctx.db, clip.id, { status: "waiting" });
        stop(e);
        return result;
      }
      await repo.updateClip(ctx.db, clip.id, { status: "failed", error: problemOf(e), finished_at: new Date().toISOString() });
      result.failed++;
    }
  }

  // 2. Follow clips the computer is making, and fetch the finished ones.
  const making = await repo.listClips(ctx.db, { status: ["making"] });
  if (waiting.length === 0 && making.length === 0) {
    // Nothing to send or fetch: still ask the computer, so "Connected" means it answered just now
    // and a phone it has unlinked hears so.
    try {
      await ctx.client.json("GET", "/api/health", undefined, undefined, 8000);
    } catch (e) {
      if (e instanceof LinkError && e.kind !== "api") stop(e);
      else result.problem = problemOf(e);
    }
    return result;
  }
  for (const clip of making) {
    if (!clip.remote_id || clip.computer_id !== ctx.computerId) continue;
    try {
      const gen = await ctx.client.json<Generation>("GET", `/api/generations/${clip.remote_id}`);
      if (gen.status === "done") {
        const { data } = await ctx.client.bytes(`/api/generations/${clip.remote_id}/audio?format=${clip.format}`);
        ensureSpace(ctx.files, data.length);
        if ((await statusOf(ctx.db, clip.id)) !== "making") continue; // stopped meanwhile
        const name = clipName(clip.id, clip.format);
        await ctx.files.write(name, data);
        await repo.updateClip(ctx.db, clip.id, {
          status: "done", progress: 1, file: name, note: gen.note, finished_at: new Date().toISOString(),
          duration_s: gen.duration_s ?? (clip.format === "wav" ? wavSeconds(data) : null),
        });
        result.finished++;
      } else if (gen.status === "failed" || gen.status === "cancelled" || gen.status === "interrupted") {
        await repo.updateClip(ctx.db, clip.id, {
          status: "failed", error: gen.error || STOPPED_ON_COMPUTER[gen.status] || "The computer couldn't make this clip.",
          finished_at: new Date().toISOString(),
        });
        result.failed++;
      } else {
        await repo.updateClip(ctx.db, clip.id, { progress: gen.progress ?? 0, note: gen.phase === "loading" ? "Loading the voice model on your computer" : null });
      }
    } catch (e) {
      if (e instanceof LinkError && e.status === 404) {
        await repo.updateClip(ctx.db, clip.id, { status: "failed", error: "The computer no longer has this clip. Make it again to retry." });
        result.failed++;
        continue;
      }
      if (e instanceof LinkError && e.kind !== "api") {
        stop(e);
        return result;
      }
      result.problem = problemOf(e); // e.g. storage full: keep the clip on the computer and try again later
    }
  }
  return result;
}

/** Stops a clip. Waiting clips just stop; clips on the computer are cancelled there too when it can be reached. */
export async function cancelClip(ctx: Pick<QueueContext, "db"> & { client: LinkClient | null }, clipId: string): Promise<void> {
  const clip = await repo.getClip(ctx.db, clipId);
  if (!repo.OPEN_STATUSES.includes(clip.status)) return;
  if (clip.remote_id && ctx.client) {
    try {
      await ctx.client.json("POST", `/api/generations/${clip.remote_id}/cancel`);
    } catch {
      // The computer can't be reached; it will finish the clip, but the phone won't fetch it.
    }
  }
  await repo.updateClip(ctx.db, clipId, { status: "cancelled", finished_at: new Date().toISOString() });
}

// ------------------------------------------------------------------ the computer's own library

export async function fetchEngines(ctx: Pick<QueueContext, "db" | "client">): Promise<EngineInfo[]> {
  const engines = await ctx.client.json<EngineInfo[]>("GET", "/api/engines");
  await repo.setSetting(ctx.db, "engines_cache", JSON.stringify({ at: new Date().toISOString(), engines }));
  return engines;
}

export async function cachedEngines(db: Db): Promise<{ at: string; engines: EngineInfo[] } | null> {
  const raw = await repo.getSetting(db, "engines_cache");
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** Copies one of the computer's voices to the phone. */
export async function saveComputerVoice(ctx: QueueContext, remote: Voice): Promise<repo.LocalVoice> {
  const { data } = await ctx.client.bytes(`/api/voices/${remote.id}/package`);
  const pkg = readPackage(data);
  ensureSpace(ctx.files, pkg.sample.length);
  const id = ctx.newId();
  const file = `voices/${id}/sample.${pkg.sampleExt}`;
  await ctx.files.write(file, pkg.sample);
  const voice = await repo.createVoice(ctx.db, id, {
    ...pkg.text, consent: true, consent_confirmed_at: pkg.text.consent_confirmed_at,
  }, { file, seconds: remote.recording?.duration_s ?? wavSeconds(pkg.sample), bytes: pkg.sample.length });
  await repo.setRemoteVoice(ctx.db, id, ctx.computerId, remote.id); // already there; no need to send it back
  return voice;
}

/** Copies one of the computer's finished clips to the phone. */
export async function saveComputerClip(ctx: QueueContext, gen: Generation, format: "wav" | "mp3"): Promise<repo.Clip> {
  const { data } = await ctx.client.bytes(`/api/generations/${gen.id}/audio?format=${format}`);
  ensureSpace(ctx.files, data.length);
  const id = ctx.newId();
  const file = clipName(id, format);
  await ctx.files.write(file, data);
  return repo.addFinishedClip(ctx.db, {
    id, voice_id: null, voice_name: gen.voice_name ?? "", text: gen.text, language: gen.language, engine_id: gen.engine_id,
    settings: gen.settings, format, title: gen.title, file, duration_s: gen.duration_s ?? null, remote_id: gen.id,
    computer_id: ctx.computerId, origin: "computer", created_at: gen.created_at, finished_at: gen.finished_at, note: gen.note,
  });
}
