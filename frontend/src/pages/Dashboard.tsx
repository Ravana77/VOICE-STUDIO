import { Link } from "react-router-dom";
import { api, LANGUAGE_NAMES, formatBytes } from "../api";
import { useAsync } from "../useAsync";
import { ErrorNotice, PageHeader, Row, Skeleton } from "../components/ui";

export default function Dashboard() {
  const stats = useAsync(api.stats);
  const system = useAsync(api.system);
  const engines = useAsync(api.engines);
  const realEngines = engines.data?.filter((e) => !e.is_test_engine) ?? [];

  return (
    <div className="page">
      <PageHeader
        title="Dashboard"
        subtitle="Your private voice library and speech studio. Everything stays on this computer."
        actions={<Link className="btn btn-primary" to="/record">Add a voice</Link>}
      />

      {stats.error && <ErrorNotice message={stats.error} onRetry={stats.reload} />}

      <div className="grid grid-3">
        {(["voices", "collections", "generations"] as const).map((key) => (
          <div className="card card-pad" key={key}>
            <div className="stat-label">{key === "voices" ? "Saved voices" : key === "collections" ? "Collections" : "Generated clips"}</div>
            <div className="stat-value">{stats.data ? stats.data[key] : "–"}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-2 section">
        <section className="card">
          <div className="card-head"><h2 className="card-title">This computer</h2></div>
          <div className="card-body rows">
            {system.loading && !system.data ? (
              <><Skeleton /><div style={{ height: 10 }} /><Skeleton width="70%" /></>
            ) : system.error ? (
              <ErrorNotice message={system.error} onRetry={system.reload} />
            ) : system.data && (
              <>
                <Row k="Graphics card">
                  {system.data.gpu.available ? (
                    <>{system.data.gpu.name} · {((system.data.gpu.vram_total_mb ?? 0) / 1024).toFixed(1)} GB</>
                  ) : (
                    <span className="badge badge-warn">No NVIDIA GPU detected</span>
                  )}
                </Row>
                <Row k="Audio tools (ffmpeg)">
                  {system.data.tools.ffmpeg ? <span className="badge badge-ok">Found</span> : <span className="badge badge-warn">Not installed</span>}
                </Row>
                <Row k="Free disk space">{formatBytes(system.data.storage.disk_free_bytes)}</Row>
                <Row k="Network">{system.data.network.local_only ? "This computer only" : "Visible on your network"}</Row>
              </>
            )}
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <h2 className="card-title">Speech engines</h2>
            <Link className="btn btn-sm btn-ghost" to="/settings">Manage</Link>
          </div>
          <div className="card-body rows">
            {engines.error ? (
              <ErrorNotice message={engines.error} onRetry={engines.reload} />
            ) : (
              realEngines.map((e) => (
                <Row key={e.id} k={e.languages.map((l) => LANGUAGE_NAMES[l] ?? l).join(", ")}>
                  {e.ready ? <span className="badge badge-ok">Ready</span> : <Link to="/settings" className="badge badge-warn">Download in Settings</Link>}
                </Row>
              ))
            )}
            {!engines.loading && realEngines.length > 0 && !realEngines.some((e) => e.ready) && (
              <p className="list-sub" style={{ margin: "10px 0 0" }}>
                Until a model is downloaded, the Studio can only make a test tone.
              </p>
            )}
          </div>
        </section>
      </div>

      <section className="section">
        <h2 className="section-title">Getting started</h2>
        <div className="card">
          {[
            ["1", "Add a voice", "Record yourself or upload a clip you have permission to use.", "/record"],
            ["2", "Organise it", "Group voices into collections like Narration or Tamil.", "/library"],
            ["3", "Generate speech", "Type text, pick a saved voice and listen.", "/studio"],
          ].map(([n, title, text, to]) => (
            <Link key={n} to={to} className="list-item" style={{ textDecoration: "none" }}>
              <span className="badge badge-accent" style={{ width: 26, justifyContent: "center" }}>{n}</span>
              <div className="list-main">
                <div className="list-title">{title}</div>
                <div className="list-sub">{text}</div>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
