import { useEffect, useRef, useState } from "react";
import { IconMic } from "./Icons";

const MAX_SECONDS = 30;

function pickMimeType(): string {
  const options = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];
  return options.find((t) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t)) ?? "";
}

function describeMicError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Microphone access was blocked. Allow it from the icon in your browser's address bar, then try again.";
  if (name === "NotFoundError") return "No microphone was found. Plug one in or use Upload instead.";
  if (name === "NotReadableError") return "Another app is using the microphone. Close it and try again.";
  return "The microphone couldn't be started.";
}

export default function Recorder({ onRecorded }: { onRecorded: (blob: Blob | null) => void }) {
  const [state, setState] = useState<"idle" | "recording" | "done">("idle");
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<number | null>(null);
  const raf = useRef<number | null>(null);
  const audioCtx = useRef<AudioContext | null>(null);

  function cleanup() {
    if (timer.current) window.clearInterval(timer.current);
    if (raf.current) cancelAnimationFrame(raf.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    audioCtx.current?.close().catch(() => undefined);
    timer.current = raf.current = null;
    stream.current = null;
    audioCtx.current = null;
    setLevel(0);
  }

  useEffect(() => () => {
    cleanup();
    if (url) URL.revokeObjectURL(url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function start() {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This browser can't record audio. Use Upload instead.");
      return;
    }
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
      stream.current = media;
      const mimeType = pickMimeType();
      const rec = new MediaRecorder(media, mimeType ? { mimeType } : undefined);
      const chunks: BlobPart[] = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        cleanup();
        setUrl((old) => {
          if (old) URL.revokeObjectURL(old);
          return URL.createObjectURL(blob);
        });
        setState("done");
        onRecorded(blob);
      };
      recorder.current = rec;

      const ctx = new AudioContext();
      audioCtx.current = ctx;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaStreamSource(media).connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      const tick = () => {
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
        raf.current = requestAnimationFrame(tick);
      };
      tick();

      const began = Date.now();
      setSeconds(0);
      timer.current = window.setInterval(() => {
        const s = (Date.now() - began) / 1000;
        setSeconds(s);
        if (s >= MAX_SECONDS) stop();
      }, 100);
      rec.start(250);
      setState("recording");
      onRecorded(null);
    } catch (err) {
      cleanup();
      setError(describeMicError(err));
    }
  }

  function stop() {
    if (recorder.current?.state === "recording") recorder.current.stop();
  }

  function retake() {
    if (url) URL.revokeObjectURL(url);
    setUrl(null);
    setState("idle");
    setSeconds(0);
    onRecorded(null);
  }

  const quality = seconds < 3 ? "Too short" : seconds < 5 ? "Usable" : seconds <= 12 ? "Ideal length" : "Long (about the first 12 s used)";

  return (
    <div className="recorder">
      {error && <div className="notice notice-error" role="alert" style={{ marginBottom: 14 }}>{error}</div>}
      <div className="recorder-stage">
        <button
          type="button"
          className={`rec-button${state === "recording" ? " is-recording" : ""}`}
          onClick={state === "recording" ? stop : start}
          aria-label={state === "recording" ? "Stop recording" : "Start recording"}
          disabled={state === "done"}
          style={{ ["--level" as string]: level }}
        >
          {state === "recording" ? <span className="rec-square" /> : <IconMic width={28} height={28} />}
        </button>
        <div className="rec-meta">
          <div className="rec-time" aria-live="polite">{seconds.toFixed(1)} s</div>
          <div className="list-sub">
            {state === "idle" && "Press to start. Speak naturally, about 10 seconds."}
            {state === "recording" && <><span className="rec-dot" /> Recording · {quality}</>}
            {state === "done" && quality}
          </div>
          <div className="meter" style={{ marginTop: 10, width: 220 }} aria-hidden="true">
            <span style={{ width: `${Math.round(level * 100)}%`, transition: "width 60ms" }} />
          </div>
        </div>
      </div>
      {state === "done" && url && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 16 }}>
          <audio controls src={url} style={{ flex: 1 }} />
          <button type="button" className="btn" onClick={retake}>Retake</button>
        </div>
      )}
    </div>
  );
}
