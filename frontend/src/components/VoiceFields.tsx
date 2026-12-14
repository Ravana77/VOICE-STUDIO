import type { Collection } from "../api";
import { LANGUAGE_NAMES } from "../api";

export interface VoiceDraft {
  name: string;
  language: string;
  accent: string;
  gender_label: string;
  description: string;
  ref_text: string;
  collection_ids: string[];
}

export const emptyDraft: VoiceDraft = { name: "", language: "en", accent: "", gender_label: "", description: "", ref_text: "", collection_ids: [] };

export default function VoiceFields({ draft, onChange, collections, showRefText = true }: {
  draft: VoiceDraft;
  onChange: (d: VoiceDraft) => void;
  collections: Collection[];
  showRefText?: boolean;
}) {
  const set = <K extends keyof VoiceDraft>(k: K, v: VoiceDraft[K]) => onChange({ ...draft, [k]: v });
  const toggle = (id: string) =>
    set("collection_ids", draft.collection_ids.includes(id) ? draft.collection_ids.filter((c) => c !== id) : [...draft.collection_ids, id]);

  return (
    <div className="form-grid">
      <label className="field">
        <span className="field-label">Name</span>
        <input className="input" required maxLength={80} value={draft.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. My narration voice" />
      </label>
      <label className="field">
        <span className="field-label">Language</span>
        <select aria-label="Language" className="select" value={draft.language} onChange={(e) => set("language", e.target.value)}>
          {Object.entries(LANGUAGE_NAMES).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
        </select>
      </label>
      <label className="field">
        <span className="field-label">Accent <span className="field-help">(optional)</span></span>
        <input className="input" maxLength={60} value={draft.accent} onChange={(e) => set("accent", e.target.value)} placeholder="e.g. Sri Lankan, Indian, British" />
      </label>
      <label className="field">
        <span className="field-label">Voice type <span className="field-help">(optional)</span></span>
        <select aria-label="Voice type" className="select" value={draft.gender_label} onChange={(e) => set("gender_label", e.target.value)}>
          <option value="">Not set</option>
          <option value="Female">Female</option>
          <option value="Male">Male</option>
          <option value="Neutral">Neutral</option>
          <option value="Character">Character</option>
        </select>
      </label>
      <label className="field span-2">
        <span className="field-label">Description <span className="field-help">(optional)</span></span>
        <input className="input" maxLength={500} value={draft.description} onChange={(e) => set("description", e.target.value)} placeholder="Warm, calm, good for audiobooks" />
      </label>
      {showRefText && (
        <label className="field span-2">
          <span className="field-label">Words spoken in the sample</span>
          <textarea className="textarea" maxLength={1000} value={draft.ref_text} onChange={(e) => set("ref_text", e.target.value)} placeholder="Type exactly what is said in the recording." />
          <span className="field-help">The speech models use this to learn the voice. It should match the recording word for word.</span>
        </label>
      )}
      {collections.length > 0 && (
        <div className="field span-2">
          <span className="field-label">Collections</span>
          <div className="chips">
            {collections.map((c) => (
              <button type="button" key={c.id} className="chip" aria-pressed={draft.collection_ids.includes(c.id)} onClick={() => toggle(c.id)}>{c.name}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
