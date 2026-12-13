import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ACTIVE_STATUSES, api, type Generation } from "../api";
import { ClipMeta, ClipPlay, Downloads, statusLabel } from "../components/ClipActions";
import Dialog from "../components/Dialog";
import { IconHistory } from "../components/Icons";
import { toast } from "../components/toast";
import { EmptyState, ErrorNotice, PageHeader, Skeleton } from "../components/ui";
import { useAsync } from "../useAsync";

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function ClipRow({ gen, onChanged, onDelete }: { gen: Generation; onChanged: () => void; onDelete: (g: Generation) => void }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(gen.title);
  useEffect(() => setTitle(gen.title), [gen.title]);

  async function save() {
    const next = title.trim();
    setEditing(false);
    if (!next || next === gen.title) return setTitle(gen.title);
    try {
      await api.renameGeneration(gen.id, next);
      onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
      setTitle(gen.title);
    }
  }

  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
      onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  }

  const active = ACTIVE_STATUSES.includes(gen.status);
  return (
    <div className="list-item" style={{ alignItems: "flex-start" }}>
      {gen.status === "done" ? <ClipPlay gen={gen} /> : <span className="play" aria-hidden style={{ opacity: 0.35 }} />}
      <div className="list-main" style={{ minWidth: 0, flex: 1 }}>
        {editing ? (
          <input className="input title-input" value={title} autoFocus maxLength={120} aria-label="Clip name"
            onChange={(e) => setTitle(e.target.value)} onBlur={save}
            onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") { setTitle(gen.title); setEditing(false); } }} />
        ) : (
          <button type="button" className="list-title" style={{ all: "unset", cursor: "text", fontWeight: 550 }}
            title="Rename" onClick={() => setEditing(true)}>{gen.title}</button>
        )}
        <div><ClipMeta gen={gen} /> <span className="list-sub">· {when(gen.created_at)}</span></div>
        {gen.status !== "done" && (
          <div className="list-sub" style={{ color: gen.status === "failed" ? "#ffb0b0" : undefined }}>
            {statusLabel(gen)}{gen.error ? `: ${gen.error}` : ""}
          </div>
        )}
        {gen.note && <div className="list-sub">{gen.note}</div>}
      </div>
      <div className="actions">
        {gen.status === "done" && <Downloads gen={gen} />}
        {active && <button type="button" className="btn btn-sm" onClick={() => act(() => api.cancelGeneration(gen.id))}>Cancel</button>}
        {!active && gen.voice_id && (
          <button type="button" className="btn btn-sm" onClick={() => act(() => api.regenerate(gen.id))}>Make another take</button>
        )}
        {!active && <button type="button" className="btn btn-sm btn-ghost" aria-label={`Delete ${gen.title}`} onClick={() => onDelete(gen)}>Delete</button>}
      </div>
    </div>
  );
}

export default function History() {
  const [voiceId, setVoiceId] = useState("");
  const voices = useAsync(() => api.voices());
  const clips = useAsync(() => api.generations({ voice_id: voiceId || undefined, limit: 500 }), [voiceId]);
  const [toDelete, setToDelete] = useState<Generation | "all" | null>(null);

  // Refresh while anything is still generating.
  const anyActive = clips.data?.some((g) => ACTIVE_STATUSES.includes(g.status));
  useEffect(() => {
    if (!anyActive) return;
    const t = window.setInterval(clips.reload, 1500);
    return () => window.clearInterval(t);
  }, [anyActive, clips.reload]);

  async function confirmDelete() {
    const target = toDelete;
    setToDelete(null);
    try {
      if (target === "all") {
        const { deleted } = await api.deleteAllGenerations();
        toast(`Deleted ${deleted} clip${deleted === 1 ? "" : "s"}.`);
      } else if (target) {
        await api.deleteGeneration(target.id);
        toast("Clip deleted.");
      }
      clips.reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  }

  const list = clips.data ?? [];
  return (
    <div className="page">
      <PageHeader title="History" subtitle="Every clip you generate, ready to play, rename, download or delete."
        actions={list.length > 0 && !voiceId ? <button type="button" className="btn btn-danger btn-sm" onClick={() => setToDelete("all")}>Delete all clips</button> : undefined} />
      <div className="toolbar">
        <select className="select" style={{ maxWidth: 260 }} value={voiceId} onChange={(e) => setVoiceId(e.target.value)} aria-label="Filter by voice">
          <option value="">All voices</option>
          {voices.data?.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
        {list.length > 0 && <span className="list-sub">{list.length} clip{list.length === 1 ? "" : "s"}</span>}
      </div>
      {clips.error ? (
        <ErrorNotice message={clips.error} onRetry={clips.reload} />
      ) : clips.loading && !clips.data ? (
        <div className="card card-pad stack"><Skeleton /><Skeleton width="80%" /></div>
      ) : list.length === 0 ? (
        <div className="card">
          <EmptyState icon={<IconHistory />} title={voiceId ? "No clips for this voice yet" : "Nothing generated yet"}
            action={<Link className="btn btn-primary" to="/studio">Open the Studio</Link>}>
            Clips you make in the Studio will appear here.
          </EmptyState>
        </div>
      ) : (
        <div className="card">
          {list.map((g) => <ClipRow key={g.id} gen={g} onChanged={clips.reload} onDelete={setToDelete} />)}
        </div>
      )}
      {toDelete && (
        <Dialog title={toDelete === "all" ? "Delete all clips?" : "Delete this clip?"} onClose={() => setToDelete(null)}
          footer={<>
            <button type="button" className="btn" onClick={() => setToDelete(null)}>Keep</button>
            <button type="button" className="btn btn-danger" onClick={confirmDelete}>Delete</button>
          </>}>
          {toDelete === "all"
            ? "Every generated clip and its audio file will be removed from this computer. Your voices stay."
            : `"${toDelete.title}" and its audio file will be removed from this computer.`}
        </Dialog>
      )}
    </div>
  );
}
