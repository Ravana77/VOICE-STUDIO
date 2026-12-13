import { useEffect, useState } from "react";
import { api, formatBytes, type AppSettings } from "../api";
import { useAsync } from "../useAsync";
import { ErrorNotice, PageHeader, Row, Skeleton } from "../components/ui";

export default function Settings() {
  const saved = useAsync(api.settings);
  const system = useAsync(api.system);
  const engines = useAsync(api.engines);
  const languages = useAsync(api.languages);
  const [draft, setDraft] = useState<AppSettings | null>(null);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (saved.data) setDraft(saved.data);
  }, [saved.data]);

  const dirty = draft && saved.data && JSON.stringify(draft) !== JSON.stringify(saved.data);

  function set<K extends keyof AppSettings>(key: K, value: AppSettings[K]) {
    setDraft((d) => (d ? { ...d, [key]: value } : d));
    setStatus(null);
  }

  async function save() {
    if (!draft) return;
    setSaving(true);
    try {
      const result = await api.updateSettings(draft);
      setDraft(result);
      saved.reload();
      setStatus({ kind: "ok", text: "Settings saved." });
    } catch (err) {
      setStatus({ kind: "error", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setSaving(false);
    }
  }

  const storage = system.data?.storage;
  const used = storage ? storage.voices_bytes + storage.generations_bytes + storage.exports_bytes + storage.models_bytes + storage.database_bytes : 0;

  return (
    <div className="page">
      <PageHeader
        title="Settings"
        subtitle="Defaults for new generations, plus what this computer can do."
        actions={<button className="btn btn-primary" onClick={save} disabled={!dirty || saving}>{saving ? "Saving…" : "Save changes"}</button>}
      />

      {status && (
        <div style={{ marginBottom: 16 }} className={`notice ${status.kind === "ok" ? "notice-ok" : "notice-error"}`} role="status">
          {status.text}
        </div>
      )}
      {saved.error && <ErrorNotice message={saved.error} onRetry={saved.reload} />}

      <section className="card">
        <div className="card-head"><h2 className="card-title">Generation defaults</h2></div>
        <div className="card-pad">
          {!draft ? <Skeleton /> : (
            <div className="form-grid">
              <label className="field">
                <span className="field-label">Output format</span>
                <select className="select" value={draft.default_output_format} onChange={(e) => set("default_output_format", e.target.value as AppSettings["default_output_format"])}>
                  <option value="wav">WAV (best quality)</option>
                  <option value="mp3">MP3 (smaller files)</option>
                </select>
              </label>
              <label className="field">
                <span className="field-label">MP3 quality</span>
                <select className="select" value={draft.mp3_bitrate_kbps} onChange={(e) => set("mp3_bitrate_kbps", Number(e.target.value) as AppSettings["mp3_bitrate_kbps"])}>
                  {[96, 128, 192, 256, 320].map((b) => <option key={b} value={b}>{b} kbps</option>)}
                </select>
              </label>
              <label className="field">
                <span className="field-label">Default language</span>
                <select className="select" value={draft.default_language} onChange={(e) => set("default_language", e.target.value as AppSettings["default_language"])}>
                  {Object.entries(languages.data ?? {}).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                </select>
              </label>
              <label className="field">
                <span className="field-label">Speaking speed · {draft.default_speed.toFixed(2)}×</span>
                <input className="range" type="range" min={0.5} max={2} step={0.05} value={draft.default_speed} onChange={(e) => set("default_speed", Number(e.target.value))} />
                <span className="field-help">Used only when the speech engine supports it.</span>
              </label>
              <label className="field">
                <span className="field-label">Run models on</span>
                <select className="select" value={draft.device_preference} onChange={(e) => set("device_preference", e.target.value as AppSettings["device_preference"])}>
                  <option value="auto">Automatic (graphics card if possible)</option>
                  <option value="cuda">Graphics card (NVIDIA)</option>
                  <option value="cpu">Processor only (slower)</option>
                </select>
              </label>
              <label className="field">
                <span className="field-label">Free graphics memory after</span>
                <select className="select" value={draft.unload_model_after_minutes} onChange={(e) => set("unload_model_after_minutes", Number(e.target.value))}>
                  <option value={0}>Each generation</option>
                  {[5, 10, 30, 60].map((m) => <option key={m} value={m}>{m} idle minutes</option>)}
                </select>
                <span className="field-help">Unloading the model gives memory back to other apps and games.</span>
              </label>
            </div>
          )}
        </div>
      </section>

      <div className="grid grid-2 section">
        <section className="card">
          <div className="card-head"><h2 className="card-title">Hardware</h2></div>
          <div className="card-body rows">
            {system.error && <ErrorNotice message={system.error} onRetry={system.reload} />}
            {system.data && (
              <>
                <Row k="Graphics card">{system.data.gpu.available ? system.data.gpu.name : "None detected"}</Row>
                {system.data.gpu.available && (
                  <Row k="Graphics memory">
                    {((system.data.gpu.vram_free_mb ?? 0) / 1024).toFixed(1)} GB free of {((system.data.gpu.vram_total_mb ?? 0) / 1024).toFixed(1)} GB
                  </Row>
                )}
                <Row k="ffmpeg">{system.data.tools.ffmpeg ? "Installed" : "Not installed"}</Row>
                <Row k="System">{system.data.platform.os}</Row>
                <Row k="Python">{system.data.platform.python}</Row>
              </>
            )}
          </div>
        </section>

        <section className="card">
          <div className="card-head"><h2 className="card-title">Storage</h2></div>
          <div className="card-body rows">
            {storage && (
              <>
                <Row k="Voices">{formatBytes(storage.voices_bytes)}</Row>
                <Row k="Generated audio">{formatBytes(storage.generations_bytes + storage.exports_bytes)}</Row>
                <Row k="Speech models">{formatBytes(storage.models_bytes)}</Row>
                <Row k="Voice Studio total">{formatBytes(used)}</Row>
                <Row k="Free on this drive">{formatBytes(storage.disk_free_bytes)}</Row>
                <div style={{ padding: "10px 0 2px" }}>
                  <div className="meter" aria-label="Disk used">
                    <span style={{ width: `${Math.max(1, 100 - (storage.disk_free_bytes / storage.disk_total_bytes) * 100)}%` }} />
                  </div>
                </div>
              </>
            )}
          </div>
        </section>
      </div>

      <section className="card section">
        <div className="card-head"><h2 className="card-title">Speech engines</h2></div>
        <div className="card-body rows">
          {engines.data?.map((e) => (
            <div className="row" key={e.id} style={{ alignItems: "flex-start" }}>
              <div>
                <div style={{ fontWeight: 550 }}>
                  {e.name} {e.is_test_engine && <span className="badge badge-warn" style={{ marginLeft: 6 }}>Test only</span>}
                </div>
                <div className="list-sub">{e.description}</div>
              </div>
              <div className="row-val list-sub">{e.licence}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="card section card-pad">
        <h2 className="card-title" style={{ marginBottom: 8 }}>About and privacy</h2>
        <p style={{ color: "var(--text-2)", margin: 0 }}>
          Voice Studio {system.data?.version ?? ""} runs only on this computer
          {system.data?.network.local_only ? " and can't be reached from other devices" : ""}. Recordings and generated
          audio are stored in <code>{storage?.data_dir ?? "data"}</code> and are never uploaded.
        </p>
      </section>
    </div>
  );
}
