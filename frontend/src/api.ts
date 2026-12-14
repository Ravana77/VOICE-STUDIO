// Typed client for the local Voice Studio backend.

export interface Health { status: string; version: string }

export interface GpuStatus {
  available: boolean;
  source: string | null;
  name?: string;
  vram_total_mb?: number;
  vram_free_mb?: number;
  driver_version?: string;
  cuda_version?: string;
  error?: string;
}

export interface SystemInfo {
  version: string;
  schema_version: number;
  platform: { os: string; python: string; machine: string };
  gpu: GpuStatus;
  tools: Record<string, boolean>;
  storage: {
    data_dir: string;
    voices_bytes: number;
    generations_bytes: number;
    exports_bytes: number;
    models_bytes: number;
    database_bytes: number;
    disk_free_bytes: number;
    disk_total_bytes: number;
  };
  network: { host: string; port: number; local_only: boolean };
}

export interface SettingSpec {
  key: string;
  label: string;
  kind: "number" | "choice";
  default: number | string;
  minimum: number | null;
  maximum: number | null;
  step: number | null;
  choices: string[];
  help: string;
}

export interface EngineInfo {
  id: string;
  name: string;
  description: string;
  languages: string[];
  sample_rate: number;
  licence: string;
  commercial_use: boolean;
  needs_reference_text: boolean;
  is_test_engine: boolean;
  experimental: boolean;
  clones_voice: boolean;
  settings: SettingSpec[];
  loaded: boolean;
  device: string | null;
  ready: boolean;
  unavailable_reason: string;
  can_download: boolean;
  download_size_mb: number | null;
  download: { state: "downloading" | "done" | "error"; error?: string } | null;
  needs_account: boolean;
  account_help: string;
}

export type GenerationStatus = "queued" | "running" | "done" | "failed" | "cancelled" | "interrupted";

export interface Generation {
  id: string;
  voice_id: string | null;
  voice_name: string | null;
  engine_id: string;
  text: string;
  language: string;
  settings: Record<string, number | string>;
  status: GenerationStatus;
  phase: "loading" | "generating" | "retrying_on_cpu" | null;
  progress: number;
  duration_s: number | null;
  elapsed_s: number | null;
  device: string | null;
  note: string | null;
  error: string | null;
  title: string;
  created_at: string;
  finished_at: string | null;
  queue_position: number | null;
}

export const ACTIVE_STATUSES: GenerationStatus[] = ["queued", "running"];

export interface AppSettings {
  default_output_format: "wav" | "mp3";
  default_language: "en" | "ta" | "hi" | "si";
  default_engine: string;
  default_speed: number;
  device_preference: "auto" | "cuda" | "cpu";
  unload_model_after_minutes: number;
  mp3_bitrate_kbps: 96 | 128 | 192 | 256 | 320;
}

export interface Collection {
  id: string;
  name: string;
  description: string;
  created_at: string;
  voice_count: number;
}

export interface Voice {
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
  collection_ids: string[];
  recording: { duration_s: number; sample_rate: number; created_at: string } | null;
  generation_count: number;
  /** Only on the reply to an upload: the sample was cut to the length the models use. */
  trimmed_from_s?: number | null;
}

export type VoicePatch = Partial<Pick<Voice, "name" | "description" | "language" | "accent" | "gender_label" | "ref_text" | "collection_ids">>;

export interface Stats { voices: number; collections: number; generations: number }

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function describe(detail: unknown): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((d) => (typeof d === "object" && d && "msg" in d ? String((d as { msg: unknown }).msg) : String(d)))
      .join("; ");
  }
  return "Something went wrong";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    const isForm = init?.body instanceof FormData;
    res = await fetch(path, {
      ...init,
      headers: isForm ? init?.headers : { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError(0, "Can't reach Voice Studio. Is the app still running?");
  }
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, describe((body as { detail?: unknown }).detail));
  return body as T;
}

export const api = {
  health: () => request<Health>("/api/health"),
  system: () => request<SystemInfo>("/api/system"),
  stats: () => request<Stats>("/api/stats"),
  engines: () => request<EngineInfo[]>("/api/engines"),
  languages: () => request<Record<string, string>>("/api/settings/languages"),
  settings: () => request<AppSettings>("/api/settings"),
  updateSettings: (patch: Partial<AppSettings>) =>
    request<AppSettings>("/api/settings", { method: "PATCH", body: JSON.stringify(patch) }),
  collections: () => request<Collection[]>("/api/collections"),
  createCollection: (name: string, description = "") =>
    request<Collection>("/api/collections", { method: "POST", body: JSON.stringify({ name, description }) }),
  updateCollection: (id: string, patch: { name?: string; description?: string }) =>
    request<Collection>(`/api/collections/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteCollection: (id: string) => request<void>(`/api/collections/${id}`, { method: "DELETE" }),
  voices: (params: { collection_id?: string; language?: string; q?: string } = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString();
    return request<Voice[]>(`/api/voices${qs ? `?${qs}` : ""}`);
  },
  voice: (id: string) => request<Voice>(`/api/voices/${id}`),
  createVoice: (form: FormData) => request<Voice>("/api/voices", { method: "POST", body: form }),
  updateVoice: (id: string, patch: VoicePatch) =>
    request<Voice>(`/api/voices/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  replaceSample: (id: string, form: FormData) => request<Voice>(`/api/voices/${id}/sample`, { method: "PUT", body: form }),
  deleteVoice: (id: string, deleteGenerations = false) =>
    request<void>(`/api/voices/${id}?delete_generations=${deleteGenerations}`, { method: "DELETE" }),
  downloadEngine: (id: string, hfToken = "") =>
    request<{ state: string }>(`/api/engines/${id}/download`, { method: "POST", body: JSON.stringify(hfToken ? { hf_token: hfToken } : {}) }),
  unloadEngines: () => request<{ ok: boolean }>("/api/engines/unload", { method: "POST" }),
  generations: (params: { voice_id?: string; status?: string; limit?: number } = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]),
    ).toString();
    return request<Generation[]>(`/api/generations${qs ? `?${qs}` : ""}`);
  },
  generation: (id: string) => request<Generation>(`/api/generations/${id}`),
  generate: (body: { voice_id: string; text: string; language: string; engine_id: string; settings: Record<string, number | string> }) =>
    request<Generation>("/api/generations", { method: "POST", body: JSON.stringify(body) }),
  renameGeneration: (id: string, title: string) =>
    request<Generation>(`/api/generations/${id}`, { method: "PATCH", body: JSON.stringify({ title }) }),
  cancelGeneration: (id: string) => request<Generation>(`/api/generations/${id}/cancel`, { method: "POST" }),
  regenerate: (id: string) => request<Generation>(`/api/generations/${id}/regenerate`, { method: "POST" }),
  deleteGeneration: (id: string) => request<void>(`/api/generations/${id}`, { method: "DELETE" }),
  deleteAllGenerations: () => request<{ deleted: number }>("/api/generations", { method: "DELETE" }),
  generationAudioUrl: (id: string, format: "wav" | "mp3" = "wav", download = false) =>
    `/api/generations/${id}/audio?format=${format}${download ? "&download=true" : ""}`,
  voiceAudioUrl: (id: string, kind: "reference" | "original" = "reference", version = "") =>
    `/api/voices/${id}/audio?kind=${kind}${version ? `&v=${encodeURIComponent(version)}` : ""}`,
};

export const LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  ta: "Tamil",
  hi: "Hindi",
  si: "Sinhala",
};

export function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return m ? `${m}:${String(s).padStart(2, "0")}` : `${seconds.toFixed(1)} s`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}
