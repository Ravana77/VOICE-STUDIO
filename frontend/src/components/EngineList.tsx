import { useEffect, useState } from "react";
import { api, type EngineInfo } from "../api";
import { toast } from "./toast";

export default function EngineList({ engines, reload }: { engines: EngineInfo[]; reload: () => void }) {
  const [freeing, setFreeing] = useState(false);
  const [tokens, setTokens] = useState<Record<string, string>>({});
  const downloading = engines.some((e) => e.download?.state === "downloading");

  // While a model downloads, refresh until it finishes.
  useEffect(() => {
    if (!downloading) return;
    const t = window.setInterval(reload, 3000);
    return () => window.clearInterval(t);
  }, [downloading, reload]);

  async function download(e: EngineInfo) {
    try {
      await api.downloadEngine(e.id, tokens[e.id] ?? "");
      setTokens((t) => ({ ...t, [e.id]: "" }));
      toast(`Downloading ${e.name}. You can keep using the app.`);
      reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  }

  async function free() {
    setFreeing(true);
    try {
      await api.unloadEngines();
      toast("The speech model was unloaded and its memory freed.");
      reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setFreeing(false);
    }
  }

  const anyLoaded = engines.some((e) => e.loaded);
  return (
    <>
      {engines.map((e) => {
        const state = e.download?.state;
        return (
          <div className="row" key={e.id} style={{ alignItems: "flex-start", gap: 16 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 550, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                {e.name}
                {e.is_test_engine && <span className="badge badge-warn">Test only</span>}
                {e.experimental && <span className="badge badge-warn">Experimental</span>}
                {!e.clones_voice && !e.is_test_engine && <span className="badge">Fixed voice, no cloning</span>}
                {e.ready ? <span className="badge badge-ok">Ready</span> : <span className="badge">Not ready</span>}
                {e.loaded && <span className="badge badge-accent">Loaded on {e.device === "cuda" ? "GPU" : "CPU"}</span>}
              </div>
              <div className="list-sub">{e.description}</div>
              <div className="list-sub">{e.licence}</div>
              {!e.ready && e.unavailable_reason && <div className="list-sub" style={{ marginTop: 4 }}>{e.unavailable_reason}</div>}
              {state === "error" && <div className="list-sub" style={{ color: "#ffb0b0", marginTop: 4 }}>{e.download?.error}</div>}
              {!e.ready && e.needs_account && state !== "downloading" && !e.unavailable_reason.includes("isn't installed") && (
                <div className="field" style={{ marginTop: 10, maxWidth: 420 }}>
                  <span className="field-help">{e.account_help}</span>
                  <input className="input" type="password" autoComplete="off" placeholder="Hugging Face read token (hf_…)"
                    aria-label={`Hugging Face token for ${e.name}`} value={tokens[e.id] ?? ""}
                    onChange={(ev) => setTokens((t) => ({ ...t, [e.id]: ev.target.value }))} />
                </div>
              )}
            </div>
            <div className="row-val">
              {!e.ready && e.can_download && !e.unavailable_reason.includes("isn't installed") && (
                <button type="button" className="btn btn-sm btn-primary" disabled={state === "downloading"} onClick={() => download(e)}>
                  {state === "downloading" ? "Downloading…" : `Download model${e.download_size_mb ? ` (about ${(e.download_size_mb / 1000).toFixed(1)} GB)` : ""}`}
                </button>
              )}
            </div>
          </div>
        );
      })}
      <div className="row">
        <div>
          <div style={{ fontWeight: 550 }}>Free memory now</div>
          <div className="list-sub">Unloads the speech model from the graphics card and memory. It reloads by itself next time you generate.</div>
        </div>
        <div className="row-val">
          <button type="button" className="btn btn-sm" disabled={!anyLoaded || freeing} onClick={free}>{freeing ? "Freeing…" : "Free memory"}</button>
        </div>
      </div>
    </>
  );
}
