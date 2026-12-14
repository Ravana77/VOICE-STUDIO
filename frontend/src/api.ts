// Typed client for the local Voice Studio backend.

import type {
  AppSettings, Collection, EngineInfo, Generation, Health, Stats, SystemInfo, Voice, VoicePatch,
} from "../../shared/src/types";
import { describeDetail } from "../../shared/src/format";

// Shared with the mobile app (see /shared).
export * from "../../shared/src/types";
export { formatBytes, formatDuration } from "../../shared/src/format";
export { LANGUAGE_NAMES } from "../../shared/src/languages";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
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
  if (!res.ok) throw new ApiError(res.status, describeDetail((body as { detail?: unknown }).detail));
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
  importVoice: (form: FormData) => request<Voice>("/api/voices/import", { method: "POST", body: form }),
  voicePackageUrl: (id: string) => `/api/voices/${id}/package`,
  voiceAudioUrl: (id: string, kind: "reference" | "original" = "reference", version = "") =>
    `/api/voices/${id}/audio?kind=${kind}${version ? `&v=${encodeURIComponent(version)}` : ""}`,
};
