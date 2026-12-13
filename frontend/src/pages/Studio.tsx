import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ACTIVE_STATUSES, api, LANGUAGE_NAMES, type EngineInfo, type Generation, type SettingSpec } from "../api";
import { ClipMeta, ClipPlay, Downloads, Progress, useLiveGeneration } from "../components/ClipActions";
import { IconWave } from "../components/Icons";
import { toast } from "../components/toast";
import { EmptyState, ErrorNotice, PageHeader, Skeleton } from "../components/ui";
import { useAsync } from "../useAsync";

const MAX_TEXT = 5000;

function defaults(engine: EngineInfo | undefined): Record<string, number | string> {
  return Object.fromEntries((engine?.settings ?? []).map((s) => [s.key, s.default]));
}

function SettingControl({ spec, value, onChange }: { spec: SettingSpec; value: number | string; onChange: (v: number | string) => void }) {
  if (spec.kind === "choice") {
    return (
      <label className="field">
        <span className="field-label">{spec.label}</span>
        <select className="select" value={String(value)} onChange={(e) => onChange(e.target.value)}>
          {spec.choices.map((c) => <option key={c}>{c}</option>)}
        </select>
        {spec.help && <span className="field-help">{spec.help}</span>}
      </label>
    );
  }
  const isSeed = spec.key === "seed";
  return (
    <label className="field">
      <span className="field-label" style={{ display: "flex", justifyContent: "space-between" }}>
        {spec.label}
        {!isSeed && <span className="list-sub">{Number(value).toFixed(Number(spec.step) < 1 ? 2 : 0)}</span>}
      </span>
      {isSeed ? (
        <input className="input" type="number" value={value} min={spec.minimum ?? undefined} max={spec.maximum ?? undefined}
          onChange={(e) => onChange(e.target.value === "" ? -1 : Number(e.target.value))} />
      ) : (
        <input className="range" type="range" value={value} min={spec.minimum ?? 0} max={spec.maximum ?? 1} step={spec.step ?? 0.01}
          onChange={(e) => onChange(Number(e.target.value))} />
      )}
      {spec.help && <span className="field-help">{spec.help}</span>}
    </label>
  );
}

export default function Studio() {
  const [params] = useSearchParams();
  const voices = useAsync(() => api.voices());
  const engines = useAsync(api.engines);
  const appSettings = useAsync(api.settings);
  const recent = useAsync(() => api.generations({ limit: 6 }));

  const [voiceId, setVoiceId] = useState(params.get("voice") ?? "");
  const [engineId, setEngineId] = useState("");
  const [language, setLanguage] = useState("en");
  const [text, setText] = useState("");
  const [settings, setSettings] = useState<Record<string, number | string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<Generation | null>(null);
  const [current, setCurrent] = useLiveGeneration(submitted, () => recent.reload());

  const usable = useMemo(() => (voices.data ?? []).filter((v) => v.recording), [voices.data]);
  const engine = engines.data?.find((e) => e.id === engineId);
  const voice = usable.find((v) => v.id === voiceId);

  // Pick sensible starting choices once the data arrives.
  useEffect(() => {
    if (!voiceId && usable.length) setVoiceId(usable[0].id);
  }, [usable, voiceId]);
  useEffect(() => {
    if (engineId || !engines.data?.length) return;
    const real = engines.data.filter((e) => !e.is_test_engine);
    const preferred = engines.data.find((e) => e.id === appSettings.data?.default_engine);
    const pick = real.find((e) => e.ready) ?? preferred ?? real[0] ?? engines.data[0];
    setEngineId(pick.id);
  }, [engines.data, appSettings.data, engineId]);
  useEffect(() => {
    if (!engine) return;
    setSettings({ ...defaults(engine), ...(appSettings.data && engine.settings.some((s) => s.key === "speed") ? { speed: appSettings.data.default_speed } : {}) });
    const wanted = voice?.language ?? appSettings.data?.default_language ?? "en";
    setLanguage(engine.languages.includes(wanted) ? wanted : engine.languages[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engineId, engine?.languages.join()]);
  useEffect(() => {
    if (voice && engine?.languages.includes(voice.language)) setLanguage(voice.language);
  }, [voice, engine]);

  const active = !!current && ACTIVE_STATUSES.includes(current.status);
  const missingRefText = !!engine?.needs_reference_text && !!voice && !voice.ref_text.trim();
  const tooLong = text.length > MAX_TEXT;
  const canGenerate = !!voice && !!engine?.ready && text.trim().length > 0 && !tooLong && !missingRefText && !busy && !active;

  async function generate() {
    if (!voice || !engine) return;
    setBusy(true);
    setError(null);
    try {
      setSubmitted(await api.generate({ voice_id: voice.id, text, language, engine_id: engine.id, settings }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (!current) return;
    try {
      setCurrent(await api.cancelGeneration(current.id));
      recent.reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  }

  async function regenerate() {
    if (!current) return;
    try {
      setSubmitted(await api.regenerate(current.id));
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  }

  if (voices.loading || engines.loading) {
    return (
      <div className="page">
        <PageHeader title="Studio" subtitle="Pick a saved voice, type your text and generate speech." />
        <div className="card card-pad stack"><Skeleton width="40%" /><Skeleton /><Skeleton width="70%" /></div>
      </div>
    );
  }
  const loadError = voices.error ?? engines.error;
  if (loadError) {
    return (
      <div className="page">
        <PageHeader title="Studio" />
        <ErrorNotice message={loadError} onRetry={() => { voices.reload(); engines.reload(); }} />
      </div>
    );
  }
  if (!usable.length) {
    return (
      <div className="page">
        <PageHeader title="Studio" subtitle="Pick a saved voice, type your text and generate speech." />
        <div className="card">
          <EmptyState icon={<IconWave />} title="Add a voice to start generating"
            action={<Link className="btn btn-primary" to="/record">Add a voice</Link>}>
            Record or upload a short sample of a voice you're allowed to use, then come back here.
          </EmptyState>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader title="Studio" subtitle="Pick a saved voice, type your text and generate speech." />
      <div className="studio">
        <div className="stack">
          <section className="card card-pad stack">
            <label className="field">
              <span className="field-label">Text to speak</span>
              <textarea className="textarea studio-text" value={text} onChange={(e) => setText(e.target.value)}
                placeholder="Type or paste what the voice should say." aria-describedby="text-count" />
              <span id="text-count" className={`counter${tooLong ? " is-over" : ""}`}>
                {text.length.toLocaleString()} / {MAX_TEXT.toLocaleString()} characters
              </span>
            </label>
            {missingRefText && (
              <div className="notice">
                This engine needs the exact words spoken in {voice?.name}'s sample. <Link to="/library">Add them in the Voice Library</Link>.
              </div>
            )}
            {engine && !engine.ready && (
              <div className="notice">
                {engine.unavailable_reason} <Link to="/settings">Open Settings</Link>
              </div>
            )}
            {error && <ErrorNotice message={error} />}
            <div className="actions">
              <button type="button" className="btn btn-primary" disabled={!canGenerate} onClick={generate}>
                {busy ? "Starting…" : "Generate"}
              </button>
              {active && <button type="button" className="btn" onClick={cancel}>Cancel</button>}
            </div>
          </section>

          {current && (
            <section className="card card-pad result" aria-label="Latest clip">
              {active ? (
                <Progress key={current.id} gen={current} />
              ) : current.status === "done" ? (
                <>
                  <div className="result-row">
                    <ClipPlay gen={current} />
                    <div className="list-main">
                      <div className="list-title">{current.title}</div>
                      <ClipMeta gen={current} />
                    </div>
                  </div>
                  {current.note && <div className="notice">{current.note}</div>}
                  <div className="actions">
                    <Downloads gen={current} />
                    <button type="button" className="btn btn-sm" onClick={regenerate}>Make another take</button>
                  </div>
                </>
              ) : (
                <>
                  <ErrorNotice message={current.error ?? (current.status === "cancelled" ? "Generation was cancelled." : "Generation stopped.")} />
                  <div className="actions">
                    <button type="button" className="btn btn-sm" onClick={regenerate}>Try again</button>
                  </div>
                </>
              )}
            </section>
          )}
        </div>

        <aside className="stack">
          <section className="card card-pad stack">
            <label className="field">
              <span className="field-label">Voice</span>
              <select className="select" value={voiceId} onChange={(e) => setVoiceId(e.target.value)}>
                {usable.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Speech engine</span>
              <select className="select" value={engineId} onChange={(e) => setEngineId(e.target.value)}>
                {engines.data?.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}{e.is_test_engine ? " (test tone, not speech)" : ""}{e.ready ? "" : " (not ready)"}
                  </option>
                ))}
              </select>
              {engine && <span className="field-help">{engine.description}</span>}
            </label>
            <label className="field">
              <span className="field-label">Language</span>
              <select className="select" value={language} onChange={(e) => setLanguage(e.target.value)}>
                {engine?.languages.map((l) => <option key={l} value={l}>{LANGUAGE_NAMES[l] ?? l}</option>)}
              </select>
            </label>
          </section>
          {engine && engine.settings.length > 0 && (
            <section className="card card-pad stack" aria-label="Engine settings">
              {engine.settings.map((s) => (
                <SettingControl key={s.key} spec={s} value={settings[s.key] ?? s.default}
                  onChange={(v) => setSettings((cur) => ({ ...cur, [s.key]: v }))} />
              ))}
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSettings(defaults(engine))}>Reset to defaults</button>
            </section>
          )}
          {engine && !engine.commercial_use && !engine.is_test_engine && (
            <p className="field-help" style={{ margin: 0 }}>{engine.licence}. Clips from this engine are for personal, non-commercial use.</p>
          )}
          {!!recent.data?.length && (
            <section className="card">
              <div className="card-head"><h2 className="card-title">Recent clips</h2><Link className="btn btn-sm btn-ghost" to="/history">All</Link></div>
              {recent.data.filter((g) => g.status === "done").slice(0, 5).map((g) => (
                <div className="list-item" key={g.id}>
                  <ClipPlay gen={g} />
                  <div className="list-main" style={{ minWidth: 0 }}>
                    <div className="clip-text">{g.title}</div>
                    <ClipMeta gen={g} />
                  </div>
                </div>
              ))}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
