import { useEffect, useRef, useState } from "react";
import { ACTIVE_STATUSES, api, formatDuration, type Generation } from "../api";
import PlayButton from "./PlayButton";
import { toast } from "./toast";

const PHASE_LABEL: Record<string, string> = {
  loading: "Loading the speech model",
  generating: "Generating speech",
  retrying_on_cpu: "The graphics card ran out of memory, so this is running on the processor",
};

export function statusLabel(g: Generation): string {
  switch (g.status) {
    case "queued":
      return g.queue_position ? `Waiting, ${g.queue_position} ahead` : "Waiting to start";
    case "running":
      return PHASE_LABEL[g.phase ?? "generating"] ?? "Generating speech";
    case "done":
      return "Ready";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Cancelled";
    case "interrupted":
      return "Stopped when the app closed";
  }
}

/** Poll one clip while it is queued or running. */
export function useLiveGeneration(initial: Generation | null, onSettled?: (g: Generation) => void) {
  const [gen, setGen] = useState<Generation | null>(initial);
  const settled = useRef(onSettled);
  settled.current = onSettled;

  useEffect(() => setGen(initial), [initial]);

  const id = gen?.id;
  const active = !!gen && ACTIVE_STATUSES.includes(gen.status);
  useEffect(() => {
    if (!id || !active) return;
    let stopped = false;
    const timer = window.setInterval(async () => {
      try {
        const next = await api.generation(id);
        if (stopped) return;
        setGen(next);
        if (!ACTIVE_STATUSES.includes(next.status)) settled.current?.(next);
      } catch {
        /* keep polling; the server may be busy */
      }
    }, 700);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [id, active]);

  return [gen, setGen] as const;
}

export function Progress({ gen }: { gen: Generation }) {
  const started = useRef(Date.now());
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  const seconds = Math.round((Date.now() - started.current) / 1000);
  // F5-TTS reports progress per text chunk, so short texts jump from 0 to 100%.
  const indeterminate = gen.status === "queued" || gen.progress <= 0 || gen.progress >= 1;
  return (
    <div className="progress-block" role="status" aria-live="polite">
      <div className="progress-line">
        <span>{statusLabel(gen)}</span>
        <span className="list-sub">{seconds} s</span>
      </div>
      <div className={`meter${indeterminate ? " meter-busy" : ""}`}>
        <span style={{ width: indeterminate ? "35%" : `${Math.round(gen.progress * 100)}%` }} />
      </div>
    </div>
  );
}

export function Downloads({ gen }: { gen: Generation }) {
  return (
    <>
      <a className="btn btn-sm" href={api.generationAudioUrl(gen.id, "wav", true)} download>WAV</a>
      <a className="btn btn-sm" href={api.generationAudioUrl(gen.id, "mp3", true)} download onClick={() => toast("Preparing the MP3…")}>MP3</a>
    </>
  );
}

export function ClipMeta({ gen }: { gen: Generation }) {
  const parts = [gen.voice_name ?? "Deleted voice"];
  if (gen.duration_s) parts.push(formatDuration(gen.duration_s));
  if (gen.elapsed_s) parts.push(`made in ${formatDuration(gen.elapsed_s)}${gen.device ? ` on ${gen.device === "cuda" ? "GPU" : "CPU"}` : ""}`);
  return <span className="list-sub">{parts.join(" · ")}</span>;
}

export function ClipPlay({ gen }: { gen: Generation }) {
  return <PlayButton src={api.generationAudioUrl(gen.id)} label={gen.title} />;
}
