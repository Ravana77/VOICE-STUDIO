import { useState } from "react";
import { api } from "../api";
import Dialog from "./Dialog";
import { IconShield } from "./Icons";
import { ErrorNotice } from "./ui";
import { toast } from "./toast";

/** Adds a voice from a .vsvoice file exported by Voice Studio on another computer or a phone. */
export default function ImportVoice({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    if (!file || !consent) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.append("file", file, file.name);
    form.append("consent", "true");
    try {
      const voice = await api.importVoice(form);
      toast(`Added ${voice.name}.`);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Import a voice file"
      onClose={onClose}
      footer={<>
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" onClick={run} disabled={busy || !file || !consent}>{busy ? "Importing…" : "Import"}</button>
      </>}
    >
      <p style={{ margin: "0 0 12px", color: "var(--text-2)" }}>
        Choose a .vsvoice file saved from Voice Studio on your phone or another computer. It stays on this computer.
      </p>
      <input className="input" type="file" accept=".vsvoice,application/zip" aria-label="Voice file"
        onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(null); }} />
      <label className="consent" style={{ marginTop: 12 }}>
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>
          <span style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 600, color: "var(--text)" }}>
            <IconShield width={18} height={18} /> I'm allowed to use this voice
          </span>
          <span className="list-sub" style={{ color: "var(--text-2)" }}>
            It's my own voice, I have the speaker's permission, it's licensed for this, or it's an original character.
          </span>
        </span>
      </label>
      {error && <div style={{ marginTop: 12 }}><ErrorNotice message={error} /></div>}
    </Dialog>
  );
}
