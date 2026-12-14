import { useRef, useState, type DragEvent, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { useAsync } from "../useAsync";
import Recorder from "../components/Recorder";
import VoiceFields, { emptyDraft, type VoiceDraft } from "../components/VoiceFields";
import { IconShield } from "../components/Icons";
import { ErrorNotice, PageHeader } from "../components/ui";
import { toast } from "../components/toast";

const MAX_BYTES = 50 * 1024 * 1024;

// Sentences to read aloud. If the user reads one, it becomes the transcript automatically.
const READ_ALOUD: Record<string, string> = {
  en: "The morning was bright and calm. I walked to the market, bought fresh fruit, and talked with a few old friends along the way.",
  ta: "வணக்கம், இது என் குரலின் ஒரு சிறிய மாதிரி. இன்று வானிலை மிகவும் நன்றாக இருக்கிறது.",
  hi: "नमस्ते, यह मेरी आवाज़ का एक छोटा नमूना है। आज मौसम बहुत अच्छा है।",
  si: "ආයුබෝවන්, මෙය මගේ කටහඬේ කුඩා නියැදියකි. අද කාලගුණය ඉතා හොඳයි.",
};

export default function Record() {
  const navigate = useNavigate();
  const collections = useAsync(api.collections);
  const [mode, setMode] = useState<"record" | "upload">("record");
  const [blob, setBlob] = useState<Blob | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [draft, setDraft] = useState<VoiceDraft>({ ...emptyDraft, ref_text: READ_ALOUD.en });
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const sample = mode === "record" ? blob : file;

  function changeDraft(next: VoiceDraft) {
    // Keep the read-aloud sentence in step with the language while recording.
    if (mode === "record" && next.language !== draft.language && draft.ref_text === READ_ALOUD[draft.language]) {
      next = { ...next, ref_text: READ_ALOUD[next.language] ?? "" };
    }
    setDraft(next);
  }

  function chooseFile(f: File | undefined) {
    setError(null);
    if (!f) return;
    if (f.size > MAX_BYTES) {
      setError("That file is larger than 50 MB. Please use a shorter clip.");
      return;
    }
    if (fileUrl) URL.revokeObjectURL(fileUrl);
    setFile(f);
    setFileUrl(URL.createObjectURL(f));
    if (draft.ref_text === READ_ALOUD[draft.language]) setDraft({ ...draft, ref_text: "" });
    if (!draft.name) setDraft((d) => ({ ...d, name: f.name.replace(/\.[^.]+$/, "").slice(0, 80) }));
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    chooseFile(e.dataTransfer.files[0]);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!sample || !consent || !draft.name.trim()) return;
    setSaving(true);
    setError(null);
    const form = new FormData();
    const ext = sample.type.includes("ogg") ? "ogg" : sample.type.includes("mp4") ? "m4a" : "webm";
    form.append("file", sample, sample instanceof File ? sample.name : `recording.${ext}`);
    form.append("name", draft.name.trim());
    form.append("consent", "true");
    form.append("language", draft.language);
    form.append("accent", draft.accent);
    form.append("gender_label", draft.gender_label);
    form.append("description", draft.description);
    form.append("ref_text", draft.ref_text);
    form.append("collection_ids", draft.collection_ids.join(","));
    try {
      const voice = await api.createVoice(form);
      toast(voice.trimmed_from_s && voice.recording
        ? `Saved "${voice.name}". The sample was ${Math.round(voice.trimmed_from_s)} s, so only the first ${voice.recording.duration_s.toFixed(1)} s are used. Check that "Words spoken in the sample" only lists the words in that part.`
        : `Saved "${voice.name}" to your library.`);
      navigate("/library");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page">
      <PageHeader title="Add a voice" subtitle="Record or upload 5 to 12 seconds of clear speech, then save it as a reusable voice." />
      <form onSubmit={save} className="grid" style={{ gap: 18 }}>
        <section className="card card-pad">
          <div className="tabs" role="tablist">
            <button type="button" role="tab" className="tab" aria-selected={mode === "record"} onClick={() => setMode("record")}>Record</button>
            <button type="button" role="tab" className="tab" aria-selected={mode === "upload"} onClick={() => setMode("upload")}>Upload a file</button>
          </div>

          {mode === "record" ? (
            <div className="grid grid-2" style={{ alignItems: "center" }}>
              <Recorder onRecorded={setBlob} />
              <div className="field">
                <span className="field-label">Read this aloud</span>
                <div className="read-aloud" lang={draft.language}>{READ_ALOUD[draft.language]}</div>
                <span className="field-help">Use a quiet room and keep the microphone at the same distance.</span>
              </div>
            </div>
          ) : (
            <>
              <div
                className={`dropzone${over ? " is-over" : ""}`}
                onClick={() => input.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setOver(true); }}
                onDragLeave={() => setOver(false)}
                onDrop={onDrop}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
              >
                <div style={{ fontWeight: 600, color: "var(--text)" }}>{file ? file.name : "Drop an audio file here, or click to choose"}</div>
                <div className="list-sub" style={{ marginTop: 4 }}>WAV, MP3, M4A, FLAC, OGG or WebM · up to 50 MB</div>
              </div>
              <input ref={input} type="file" hidden accept="audio/*,.wav,.mp3,.m4a,.flac,.ogg,.webm" onChange={(e) => chooseFile(e.target.files?.[0])} />
              {fileUrl && <audio controls src={fileUrl} style={{ width: "100%", marginTop: 14 }} />}
            </>
          )}
        </section>

        <section className="card card-pad">
          <h2 className="card-title" style={{ marginBottom: 16 }}>Voice details</h2>
          <VoiceFields draft={draft} onChange={changeDraft} collections={collections.data ?? []} />
        </section>

        <label className="consent">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>
            <span style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 600, color: "var(--text)" }}>
              <IconShield width={18} height={18} /> I'm allowed to use this voice
            </span>
            <span className="list-sub" style={{ color: "var(--text-2)" }}>
              It's my own voice, I have the speaker's permission, it's a licensed sample, or it's an original synthetic character.
              I won't use it to deceive or impersonate anyone.
            </span>
          </span>
        </label>

        {error && <ErrorNotice message={error} />}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
          <button type="button" className="btn btn-ghost" onClick={() => navigate("/library")}>Cancel</button>
          <button className="btn btn-primary" disabled={!sample || !consent || !draft.name.trim() || saving}>
            {saving ? "Saving…" : "Save voice"}
          </button>
        </div>
      </form>
    </div>
  );
}
