// The phone's own library: voices, collections, clips (finished and queued), the linked computer
// and app settings. Every function takes the Db so it can be tested against real SQLite.
import type { Db, Param } from "./db";

export interface LocalVoice {
  id: string;
  name: string;
  description: string;
  language: string;
  accent: string;
  gender_label: string;
  ref_text: string;
  consent_confirmed_at: string;
  created_at: string;
  updated_at: string;
  sample_file: string | null;
  sample_seconds: number | null;
  sample_bytes: number | null;
  collection_ids: string[];
  clip_count: number;
}

export interface LocalCollection { id: string; name: string; description: string; created_at: string; voice_count: number }

/** waiting: queued until the computer is reachable. sending/making: on the computer. */
export type ClipStatus = "waiting" | "sending" | "making" | "done" | "failed" | "cancelled";
export const OPEN_STATUSES: ClipStatus[] = ["waiting", "sending", "making"];

export interface Clip {
  id: string;
  voice_id: string | null;
  voice_name: string;
  text: string;
  language: string;
  engine_id: string;
  settings: Record<string, number | string>;
  format: "wav" | "mp3";
  title: string;
  status: ClipStatus;
  progress: number;
  error: string | null;
  note: string | null;
  file: string | null;
  duration_s: number | null;
  remote_id: string | null;
  computer_id: string | null;
  origin: "phone" | "computer";
  created_at: string;
  finished_at: string | null;
}

export interface Computer {
  id: string;
  name: string;
  hosts: string[];
  port: number;
  paired_at: string;
  last_ok_at: string | null;
  last_host: string | null;
}

export interface AppPrefs {
  theme: "system" | "dark" | "light";
  default_language: string;
  default_format: "wav" | "mp3";
}

export const DEFAULT_PREFS: AppPrefs = { theme: "system", default_language: "en", default_format: "wav" };

export class NotFound extends Error {}
export class Invalid extends Error {}

const now = () => new Date().toISOString();

// ------------------------------------------------------------------ voices

type VoiceRow = Omit<LocalVoice, "collection_ids" | "clip_count"> & { collection_ids: string | null; clip_count: number };

const VOICE_SELECT = `
  SELECT v.*,
    (SELECT group_concat(collection_id) FROM voice_collections vc WHERE vc.voice_id = v.id) AS collection_ids,
    (SELECT count(*) FROM clips c WHERE c.voice_id = v.id) AS clip_count
  FROM voices v`;

function toVoice(r: VoiceRow): LocalVoice {
  return { ...r, collection_ids: r.collection_ids ? r.collection_ids.split(",") : [] };
}

export async function listVoices(db: Db, filter: { q?: string; language?: string; collectionId?: string } = {}): Promise<LocalVoice[]> {
  const where: string[] = [];
  const params: Param[] = [];
  if (filter.q?.trim()) {
    where.push("(v.name LIKE ? OR v.description LIKE ? OR v.accent LIKE ?)");
    const like = `%${filter.q.trim().replace(/[%_]/g, (c) => "\\" + c)}%`;
    params.push(like, like, like);
  }
  if (filter.language) {
    where.push("v.language = ?");
    params.push(filter.language);
  }
  if (filter.collectionId) {
    where.push("EXISTS (SELECT 1 FROM voice_collections vc WHERE vc.voice_id = v.id AND vc.collection_id = ?)");
    params.push(filter.collectionId);
  }
  const sql = `${VOICE_SELECT} ${where.length ? "WHERE " + where.join(" AND ").replace(/LIKE \?/g, "LIKE ? ESCAPE '\\'") : ""} ORDER BY v.name COLLATE NOCASE`;
  return (await db.all<VoiceRow>(sql, params)).map(toVoice);
}

export async function getVoice(db: Db, id: string): Promise<LocalVoice> {
  const row = await db.get<VoiceRow>(`${VOICE_SELECT} WHERE v.id = ?`, [id]);
  if (!row) throw new NotFound("That voice isn't on this phone any more.");
  return toVoice(row);
}

export interface VoiceInput {
  name: string;
  description?: string;
  language?: string;
  accent?: string;
  gender_label?: string;
  ref_text?: string;
  collection_ids?: string[];
}

function clean(input: VoiceInput) {
  const name = input.name.trim().slice(0, 80);
  if (!name) throw new Invalid("Please give the voice a name.");
  return {
    name,
    description: (input.description ?? "").trim().slice(0, 500),
    language: (input.language ?? "en").slice(0, 8) || "en",
    accent: (input.accent ?? "").trim().slice(0, 60),
    gender_label: (input.gender_label ?? "").trim().slice(0, 40),
    ref_text: (input.ref_text ?? "").trim().slice(0, 1000),
  };
}

export async function createVoice(
  db: Db,
  id: string,
  input: VoiceInput & { consent: boolean; consent_confirmed_at?: string },
  sample: { file: string; seconds: number | null; bytes: number },
): Promise<LocalVoice> {
  if (!input.consent) throw new Invalid("Please confirm you're allowed to use this voice.");
  const v = clean(input);
  const ts = now();
  await db.transaction(async () => {
    await db.run(
      `INSERT INTO voices (id, name, description, language, accent, gender_label, ref_text, consent_confirmed_at,
        created_at, updated_at, sample_file, sample_seconds, sample_bytes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, v.name, v.description, v.language, v.accent, v.gender_label, v.ref_text, input.consent_confirmed_at || ts, ts, ts,
        sample.file, sample.seconds, sample.bytes],
    );
    await setVoiceCollections(db, id, input.collection_ids ?? []);
  });
  return getVoice(db, id);
}

export async function updateVoice(db: Db, id: string, input: VoiceInput): Promise<LocalVoice> {
  const before = await getVoice(db, id);
  const v = clean(input);
  await db.transaction(async () => {
    await db.run(
      "UPDATE voices SET name=?, description=?, language=?, accent=?, gender_label=?, ref_text=?, updated_at=? WHERE id=?",
      [v.name, v.description, v.language, v.accent, v.gender_label, v.ref_text, now(), id],
    );
    // The computer uses the words spoken in the sample; if they changed, send the voice again.
    if (before.ref_text !== v.ref_text) await db.run("DELETE FROM remote_voices WHERE voice_id = ?", [id]);
    if (input.collection_ids) await setVoiceCollections(db, id, input.collection_ids);
  });
  return getVoice(db, id);
}

export async function replaceVoiceSample(db: Db, id: string, sample: { file: string; seconds: number | null; bytes: number }) {
  await db.transaction(async () => {
    await db.run("UPDATE voices SET sample_file=?, sample_seconds=?, sample_bytes=?, updated_at=? WHERE id=?",
      [sample.file, sample.seconds, sample.bytes, now(), id]);
    // The computer has the old sample; send the new one next time.
    await db.run("DELETE FROM remote_voices WHERE voice_id = ?", [id]);
  });
  return getVoice(db, id);
}

async function setVoiceCollections(db: Db, voiceId: string, ids: string[]) {
  await db.run("DELETE FROM voice_collections WHERE voice_id = ?", [voiceId]);
  for (const cid of [...new Set(ids)]) {
    await db.run("INSERT INTO voice_collections (voice_id, collection_id) SELECT ?, id FROM collections WHERE id = ?", [voiceId, cid]);
  }
}

/** Removes the voice; its clips stay (with the voice name kept) unless deleteClips is set. Returns files to delete. */
export async function deleteVoice(db: Db, id: string, deleteClips: boolean): Promise<string[]> {
  const voice = await getVoice(db, id);
  const files: string[] = voice.sample_file ? [voice.sample_file] : [];
  await db.transaction(async () => {
    if (deleteClips) {
      for (const c of await db.all<{ file: string | null }>("SELECT file FROM clips WHERE voice_id = ?", [id])) if (c.file) files.push(c.file);
      await db.run("DELETE FROM clips WHERE voice_id = ?", [id]);
    }
    await db.run("DELETE FROM voices WHERE id = ?", [id]);
  });
  return files;
}

// ------------------------------------------------------------------ collections

export async function listCollections(db: Db): Promise<LocalCollection[]> {
  return db.all<LocalCollection>(`
    SELECT c.*, (SELECT count(*) FROM voice_collections vc WHERE vc.collection_id = c.id) AS voice_count
    FROM collections c ORDER BY c.name COLLATE NOCASE`);
}

export async function createCollection(db: Db, id: string, name: string): Promise<void> {
  const n = name.trim().slice(0, 80);
  if (!n) throw new Invalid("Please give the collection a name.");
  if (await db.get("SELECT 1 FROM collections WHERE name = ? COLLATE NOCASE", [n])) {
    throw new Invalid(`There's already a collection called "${n}".`);
  }
  await db.run("INSERT INTO collections (id, name, created_at) VALUES (?,?,?)", [id, n, now()]);
}

export async function renameCollection(db: Db, id: string, name: string): Promise<void> {
  const n = name.trim().slice(0, 80);
  if (!n) throw new Invalid("Please give the collection a name.");
  if (await db.get("SELECT 1 FROM collections WHERE name = ? COLLATE NOCASE AND id != ?", [n, id])) {
    throw new Invalid(`There's already a collection called "${n}".`);
  }
  await db.run("UPDATE collections SET name = ? WHERE id = ?", [n, id]);
}

export async function deleteCollection(db: Db, id: string): Promise<void> {
  await db.run("DELETE FROM collections WHERE id = ?", [id]);
}

// ------------------------------------------------------------------ clips

type ClipRow = Omit<Clip, "settings"> & { settings_json: string };

function toClip(r: ClipRow): Clip {
  const { settings_json, ...rest } = r;
  let settings: Record<string, number | string> = {};
  try {
    settings = JSON.parse(settings_json);
  } catch {
    settings = {};
  }
  return { ...rest, settings };
}

export async function listClips(db: Db, filter: { voiceId?: string; status?: ClipStatus[]; limit?: number } = {}): Promise<Clip[]> {
  const where: string[] = [];
  const params: Param[] = [];
  if (filter.voiceId) {
    where.push("voice_id = ?");
    params.push(filter.voiceId);
  }
  if (filter.status?.length) {
    where.push(`status IN (${filter.status.map(() => "?").join(",")})`);
    params.push(...filter.status);
  }
  const sql = `SELECT * FROM clips ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY created_at DESC LIMIT ?`;
  params.push(filter.limit ?? 500);
  return (await db.all<ClipRow>(sql, params)).map(toClip);
}

export async function getClip(db: Db, id: string): Promise<Clip> {
  const row = await db.get<ClipRow>("SELECT * FROM clips WHERE id = ?", [id]);
  if (!row) throw new NotFound("That clip isn't on this phone any more.");
  return toClip(row);
}

export interface ClipRequest {
  voice_id: string;
  text: string;
  language: string;
  engine_id: string;
  settings: Record<string, number | string>;
  format: "wav" | "mp3";
}

export const MAX_TEXT = 5000;

/** Queues a clip. It's made on the linked computer as soon as the phone can reach it. */
export async function queueClip(db: Db, id: string, req: ClipRequest, title: string): Promise<Clip> {
  const text = req.text.trim();
  if (!text) throw new Invalid("Type some text to speak.");
  if (text.length > MAX_TEXT) throw new Invalid(`That's ${text.length} characters. The limit is ${MAX_TEXT}.`);
  const voice = await getVoice(db, req.voice_id);
  if (!voice.sample_file) throw new Invalid("This voice has no sample yet.");
  await db.run(
    `INSERT INTO clips (id, voice_id, voice_name, text, language, engine_id, settings_json, format, title, status, created_at)
     VALUES (?,?,?,?,?,?,?,?,?, 'waiting', ?)`,
    [id, voice.id, voice.name, text, req.language, req.engine_id, JSON.stringify(req.settings), req.format, title, now()],
  );
  return getClip(db, id);
}

export async function addFinishedClip(db: Db, clip: Omit<Clip, "status" | "progress" | "error" | "note"> & { note?: string | null }) {
  await db.run(
    `INSERT INTO clips (id, voice_id, voice_name, text, language, engine_id, settings_json, format, title, status, progress,
       note, file, duration_s, remote_id, computer_id, origin, created_at, finished_at)
     VALUES (?,?,?,?,?,?,?,?,?, 'done', 1, ?,?,?,?,?,?,?,?)`,
    [clip.id, clip.voice_id, clip.voice_name, clip.text, clip.language, clip.engine_id, JSON.stringify(clip.settings), clip.format,
      clip.title, clip.note ?? null, clip.file, clip.duration_s, clip.remote_id, clip.computer_id, clip.origin, clip.created_at, clip.finished_at],
  );
  return getClip(db, clip.id);
}

export async function updateClip(db: Db, id: string, patch: Partial<Pick<Clip,
  "status" | "progress" | "error" | "note" | "file" | "duration_s" | "remote_id" | "computer_id" | "finished_at" | "title">>) {
  const keys = Object.keys(patch) as (keyof typeof patch)[];
  if (!keys.length) return;
  await db.run(`UPDATE clips SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`,
    [...keys.map((k) => (patch[k] ?? null) as Param), id]);
}

export async function deleteClip(db: Db, id: string): Promise<string | null> {
  const clip = await getClip(db, id);
  await db.run("DELETE FROM clips WHERE id = ?", [id]);
  return clip.file;
}

/** Makes a fresh queued copy of a clip (same voice, text and settings). */
export async function requeueClip(db: Db, id: string, newId: string): Promise<Clip> {
  const c = await getClip(db, id);
  if (!c.voice_id) throw new Invalid("The voice for this clip was deleted, so it can't be made again.");
  return queueClip(db, newId, { voice_id: c.voice_id, text: c.text, language: c.language, engine_id: c.engine_id, settings: c.settings, format: c.format }, c.title);
}

// ------------------------------------------------------------------ the linked computer

type ComputerRow = Omit<Computer, "hosts"> & { hosts_json: string };

export async function getComputer(db: Db): Promise<Computer | null> {
  const row = await db.get<ComputerRow>("SELECT * FROM computers ORDER BY paired_at DESC LIMIT 1");
  if (!row) return null;
  const { hosts_json, ...rest } = row;
  return { ...rest, hosts: JSON.parse(hosts_json) };
}

export async function saveComputer(db: Db, c: Omit<Computer, "last_ok_at" | "last_host" | "paired_at">): Promise<void> {
  await db.transaction(async () => {
    // One computer at a time; pairing a new one replaces the old.
    await db.run("DELETE FROM computers");
    await db.run("DELETE FROM remote_voices WHERE computer_id != ?", [c.id]);
    await db.run("INSERT INTO computers (id, name, hosts_json, port, paired_at) VALUES (?,?,?,?,?)",
      [c.id, c.name, JSON.stringify(c.hosts), c.port, now()]);
  });
}

export async function markComputerSeen(db: Db, id: string, host: string): Promise<void> {
  await db.run("UPDATE computers SET last_ok_at = ?, last_host = ? WHERE id = ?", [now(), host, id]);
}

export async function forgetComputer(db: Db): Promise<void> {
  await db.transaction(async () => {
    await db.run("DELETE FROM computers");
    await db.run("DELETE FROM remote_voices");
  });
}

export async function getRemoteVoice(db: Db, voiceId: string, computerId: string): Promise<string | null> {
  const r = await db.get<{ remote_voice_id: string }>(
    "SELECT remote_voice_id FROM remote_voices WHERE voice_id = ? AND computer_id = ?", [voiceId, computerId]);
  return r?.remote_voice_id ?? null;
}

export async function setRemoteVoice(db: Db, voiceId: string, computerId: string, remoteId: string | null): Promise<void> {
  if (remoteId === null) {
    await db.run("DELETE FROM remote_voices WHERE voice_id = ? AND computer_id = ?", [voiceId, computerId]);
  } else {
    await db.run("INSERT OR REPLACE INTO remote_voices (voice_id, computer_id, remote_voice_id) VALUES (?,?,?)", [voiceId, computerId, remoteId]);
  }
}

// ------------------------------------------------------------------ settings

export async function getSetting(db: Db, key: string): Promise<string | null> {
  return (await db.get<{ value: string }>("SELECT value FROM settings WHERE key = ?", [key]))?.value ?? null;
}

export async function setSetting(db: Db, key: string, value: string): Promise<void> {
  await db.run("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", [key, value]);
}

export async function getPrefs(db: Db): Promise<AppPrefs> {
  const raw = await getSetting(db, "prefs");
  try {
    return { ...DEFAULT_PREFS, ...(raw ? JSON.parse(raw) : {}) };
  } catch {
    return DEFAULT_PREFS;
  }
}

export async function setPrefs(db: Db, patch: Partial<AppPrefs>): Promise<AppPrefs> {
  const next = { ...(await getPrefs(db)), ...patch };
  await setSetting(db, "prefs", JSON.stringify(next));
  return next;
}

export async function stats(db: Db) {
  const r = await db.get<{ voices: number; clips: number; waiting: number; collections: number }>(`
    SELECT (SELECT count(*) FROM voices) AS voices,
           (SELECT count(*) FROM clips WHERE status = 'done') AS clips,
           (SELECT count(*) FROM clips WHERE status IN ('waiting','sending','making')) AS waiting,
           (SELECT count(*) FROM collections) AS collections`);
  return r ?? { voices: 0, clips: 0, waiting: 0, collections: 0 };
}
