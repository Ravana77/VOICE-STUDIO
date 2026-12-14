import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, formatDuration, LANGUAGE_NAMES, type Collection, type Voice } from "../api";
import { useAsync } from "../useAsync";
import { IconFolder, IconLibrary, IconPlus } from "../components/Icons";
import { EmptyState, ErrorNotice, PageHeader } from "../components/ui";
import Dialog from "../components/Dialog";
import ImportVoice from "../components/ImportVoice";
import PlayButton from "../components/PlayButton";
import VoiceFields, { type VoiceDraft } from "../components/VoiceFields";
import { toast } from "../components/toast";

function toDraft(v: Voice): VoiceDraft {
  return { name: v.name, language: v.language, accent: v.accent, gender_label: v.gender_label, description: v.description, ref_text: v.ref_text, collection_ids: v.collection_ids };
}

export default function Library() {
  const [q, setQ] = useState("");
  const [language, setLanguage] = useState("");
  const [collectionId, setCollectionId] = useState("");
  const voices = useAsync(() => api.voices({ q, language, collection_id: collectionId }), [q, language, collectionId]);
  const collections = useAsync(api.collections);
  const [editing, setEditing] = useState<{ voice: Voice; draft: VoiceDraft } | null>(null);
  const [deleting, setDeleting] = useState<{ voice: Voice; withClips: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);

  const cols = collections.data ?? [];
  const colName = (id: string) => cols.find((c) => c.id === id)?.name;

  async function saveEdit() {
    if (!editing) return;
    setBusy(true);
    setError(null);
    try {
      await api.updateVoice(editing.voice.id, editing.draft);
      setEditing(null);
      voices.reload();
      collections.reload();
      toast("Voice updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    try {
      await api.deleteVoice(deleting.voice.id, deleting.withClips);
      toast(`Deleted "${deleting.voice.name}" and its recordings.`);
      setDeleting(null);
      voices.reload();
      collections.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const filtered = q || language || collectionId;

  return (
    <div className="page">
      <PageHeader
        title="Voice Library"
        subtitle="Saved voices you can reuse any time, grouped into collections."
        actions={<>
          <button className="btn" onClick={() => setImporting(true)}>Import voice file</button>
          <Link className="btn btn-primary" to="/record"><IconPlus width={16} height={16} />Add voice</Link>
        </>}
      />

      <div className="toolbar">
        <input className="input" style={{ flex: "1 1 220px" }} placeholder="Search voices" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search voices" />
        <select className="select" value={language} onChange={(e) => setLanguage(e.target.value)} aria-label="Language">
          <option value="">All languages</option>
          {Object.entries(LANGUAGE_NAMES).map(([c, l]) => <option key={c} value={c}>{l}</option>)}
        </select>
        <select className="select" value={collectionId} onChange={(e) => setCollectionId(e.target.value)} aria-label="Collection">
          <option value="">All collections</option>
          {cols.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>

      {voices.error && <ErrorNotice message={voices.error} onRetry={voices.reload} />}
      {error && !editing && !deleting && <div style={{ marginBottom: 12 }}><ErrorNotice message={error} /></div>}

      {voices.data && voices.data.length === 0 ? (
        <div className="card">
          {filtered ? (
            <EmptyState icon={<IconLibrary />} title="No voices match">Try another search or filter.</EmptyState>
          ) : (
            <EmptyState icon={<IconLibrary />} title="No voices yet" action={<Link className="btn btn-primary" to="/record">Add your first voice</Link>}>
              Record or upload a short clip of an authorised voice and it will be saved here for reuse.
            </EmptyState>
          )}
        </div>
      ) : (
        <div className="voice-grid">
          {voices.data?.map((v) => (
            <article className="card voice-card" key={v.id}>
              <div className="voice-card-top">
                {v.recording && <PlayButton src={api.voiceAudioUrl(v.id, "reference", v.updated_at)} label={v.name} />}
                <div style={{ minWidth: 0 }}>
                  <div className="voice-name" title={v.name}>{v.name}</div>
                  <div className="list-sub">{[v.gender_label, v.accent].filter(Boolean).join(" · ") || "No details"}</div>
                </div>
              </div>
              {v.description && <div className="list-sub" style={{ color: "var(--text-2)" }}>{v.description}</div>}
              <div className="voice-tags">
                <span className="badge badge-accent">{LANGUAGE_NAMES[v.language] ?? v.language}</span>
                {v.recording && <span className="badge">{formatDuration(v.recording.duration_s)}</span>}
                {!v.ref_text && <span className="badge badge-warn" title="Speech models need the words spoken in the sample">No transcript</span>}
                {v.collection_ids.map((id) => colName(id) && <span className="badge" key={id}>{colName(id)}</span>)}
              </div>
              <div style={{ display: "flex", gap: 6, marginTop: "auto" }}>
                <Link className="btn btn-sm" to={`/studio?voice=${v.id}`}>Use in Studio</Link>
                <button className="btn btn-sm btn-ghost" onClick={() => { setError(null); setEditing({ voice: v, draft: toDraft(v) }); }}>Edit</button>
                {v.recording && <a className="btn btn-sm btn-ghost" href={api.voicePackageUrl(v.id)} download title="Save as a .vsvoice file to move to your phone or another computer">Export</a>}
                <button className="btn btn-sm btn-ghost btn-danger" onClick={() => { setError(null); setDeleting({ voice: v, withClips: false }); }}>Delete</button>
              </div>
            </article>
          ))}
        </div>
      )}

      <Collections collections={cols} reload={() => { collections.reload(); voices.reload(); }} error={collections.error} />

      {importing && <ImportVoice onClose={() => setImporting(false)} onDone={() => { setImporting(false); voices.reload(); }} />}

      {editing && (
        <Dialog
          title={`Edit ${editing.voice.name}`}
          onClose={() => setEditing(null)}
          footer={<>
            <button className="btn btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
            <button className="btn btn-primary" onClick={saveEdit} disabled={busy || !editing.draft.name.trim()}>Save</button>
          </>}
        >
          {error && <div style={{ marginBottom: 12 }}><ErrorNotice message={error} /></div>}
          <VoiceFields draft={editing.draft} onChange={(d) => setEditing({ ...editing, draft: d })} collections={cols} />
        </Dialog>
      )}

      {deleting && (
        <Dialog
          title={`Delete ${deleting.voice.name}?`}
          onClose={() => setDeleting(null)}
          footer={<>
            <button className="btn btn-ghost" onClick={() => setDeleting(null)}>Cancel</button>
            <button className="btn btn-danger" onClick={confirmDelete} disabled={busy}>Delete voice</button>
          </>}
        >
          <p style={{ margin: "0 0 12px", color: "var(--text-2)" }}>
            The voice profile and its original and processed recordings are removed from this computer. This can't be undone.
          </p>
          {deleting.voice.generation_count > 0 && (
            <label style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <input type="checkbox" checked={deleting.withClips} onChange={(e) => setDeleting({ ...deleting, withClips: e.target.checked })} />
              Also delete the {deleting.voice.generation_count} clip{deleting.voice.generation_count === 1 ? "" : "s"} made with this voice
            </label>
          )}
          {error && <div style={{ marginTop: 12 }}><ErrorNotice message={error} /></div>}
        </Dialog>
      )}
    </div>
  );
}

function Collections({ collections, reload, error: loadError }: { collections: Collection[]; reload: () => void; error: string | null }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      reload();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    }
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    if (name.trim() && (await run(() => api.createCollection(name.trim())))) setName("");
  }

  async function rename(e: FormEvent) {
    e.preventDefault();
    if (editing && (await run(() => api.updateCollection(editing.id, { name: editing.name.trim() })))) setEditing(null);
  }

  return (
    <section className="section">
      <h2 className="section-title">Collections</h2>
      {(error || loadError) && <div style={{ marginBottom: 12 }}><ErrorNotice message={error ?? loadError ?? ""} /></div>}
      <div className="card">
        <form onSubmit={create} className="list-item" style={{ gap: 10 }}>
          <input className="input" style={{ flex: 1 }} placeholder="New collection, e.g. Narration, Tamil, Characters" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} aria-label="New collection name" />
          <button className="btn btn-primary" disabled={!name.trim()}>Create</button>
        </form>
        {collections.length === 0 && (
          <EmptyState icon={<IconFolder />} title="No collections">Collections help you find voices quickly, for example Personal, Narration or English.</EmptyState>
        )}
        {collections.map((c) => (
          <div className="list-item" key={c.id}>
            <IconFolder width={18} height={18} style={{ color: "var(--text-3)" }} />
            <div className="list-main">
              {editing?.id === c.id ? (
                <form onSubmit={rename} style={{ display: "flex", gap: 8 }}>
                  <input className="input" autoFocus value={editing.name} maxLength={60} onChange={(e) => setEditing({ ...editing, name: e.target.value })} aria-label="Collection name" />
                  <button className="btn btn-sm btn-primary">Save</button>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
                </form>
              ) : (
                <>
                  <div className="list-title">{c.name}</div>
                  <div className="list-sub">{c.voice_count} {c.voice_count === 1 ? "voice" : "voices"}</div>
                </>
              )}
            </div>
            {editing?.id !== c.id && (
              <>
                <button className="btn btn-sm btn-ghost" onClick={() => setEditing({ id: c.id, name: c.name })}>Rename</button>
                <button className="btn btn-sm btn-ghost btn-danger" onClick={() => window.confirm(`Delete the collection "${c.name}"? The voices in it are kept.`) && run(() => api.deleteCollection(c.id))}>Delete</button>
              </>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
