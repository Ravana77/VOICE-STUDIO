import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, type Collection } from "../api";
import { useAsync } from "../useAsync";
import { IconFolder, IconLibrary, IconPlus } from "../components/Icons";
import { EmptyState, ErrorNotice, PageHeader } from "../components/ui";

export default function Library() {
  const collections = useAsync(api.collections);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.createCollection(name.trim());
      setName("");
      collections.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function rename(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setError(null);
    try {
      await api.updateCollection(editing.id, { name: editing.name.trim() });
      setEditing(null);
      collections.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function remove(c: Collection) {
    const ok = window.confirm(`Delete the collection "${c.name}"? The voices in it are kept.`);
    if (!ok) return;
    setError(null);
    try {
      await api.deleteCollection(c.id);
      collections.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="page">
      <PageHeader
        title="Voice Library"
        subtitle="Saved voices you can reuse any time, grouped into collections."
        actions={<Link className="btn btn-primary" to="/record"><IconPlus width={16} height={16} />Add voice</Link>}
      />

      <div className="card">
        <EmptyState icon={<IconLibrary />} title="No voices yet">
          Voice profiles arrive in the next development step: you'll record or upload an authorised clip and save it here.
        </EmptyState>
      </div>

      <section className="section">
        <h2 className="section-title">Collections</h2>
        {error && <div style={{ marginBottom: 12 }}><ErrorNotice message={error} /></div>}
        <div className="card">
          <form onSubmit={create} className="list-item" style={{ gap: 10 }}>
            <input
              className="input"
              style={{ flex: 1 }}
              placeholder="New collection, e.g. Narration, Tamil, Characters"
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
              aria-label="New collection name"
            />
            <button className="btn btn-primary" disabled={busy || !name.trim()}>Create</button>
          </form>
          {collections.error && <div className="card-body"><ErrorNotice message={collections.error} onRetry={collections.reload} /></div>}
          {collections.data?.length === 0 && (
            <EmptyState icon={<IconFolder />} title="No collections">
              Collections help you find voices quickly, for example Personal, Narration or English.
            </EmptyState>
          )}
          {collections.data?.map((c) => (
            <div className="list-item" key={c.id}>
              <IconFolder width={18} height={18} style={{ color: "var(--text-3)" }} />
              <div className="list-main">
                {editing?.id === c.id ? (
                  <form onSubmit={rename} style={{ display: "flex", gap: 8 }}>
                    <input
                      className="input"
                      autoFocus
                      value={editing.name}
                      maxLength={60}
                      onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                      aria-label="Collection name"
                    />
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
                  <button className="btn btn-sm btn-ghost btn-danger" onClick={() => remove(c)}>Delete</button>
                </>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
