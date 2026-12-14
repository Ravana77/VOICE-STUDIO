// Data shapes of the Voice Studio API, shared by the desktop web app and the mobile app.
// Keep in step with backend/voice_studio/api/*.py.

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
