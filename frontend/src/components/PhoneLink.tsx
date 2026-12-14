import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { ErrorNotice, Row, Skeleton } from "./ui";
import { toast } from "./toast";

interface LinkDevice { id: string; name: string; created_at: number; last_seen: number | null; pending_until?: number | null }
interface LinkStatus {
  enabled: boolean;
  running: boolean;
  port: number;
  error: string | null;
  addresses: string[];
  computer_name: string;
  devices: LinkDevice[];
  pairing_uri?: string;
  warning?: string;
  device_id?: string;
  expires_at?: number;
}

async function call(path: string, init?: RequestInit): Promise<LinkStatus> {
  const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json" } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof body.detail === "string" ? body.detail : "Something went wrong");
  return body as LinkStatus;
}

/** Draws a QR code as SVG squares (no images or inline HTML, so the page's strict CSP is kept). */
function Qr({ text }: { text: string }) {
  const qr = useMemo(() => QRCode.create(text, { errorCorrectionLevel: "M" }), [text]);
  const n = qr.modules.size;
  const cells: string[] = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.modules.get(x, y)) cells.push(`M${x + 2} ${y + 2}h1v1h-1z`);
  return (
    <svg viewBox={`0 0 ${n + 4} ${n + 4}`} width={240} height={240} role="img" aria-label="Pairing code"
      style={{ background: "#fff", borderRadius: 8, display: "block" }} shapeRendering="crispEdges">
      <path d={cells.join("")} fill="#000" />
    </svg>
  );
}

function when(ts: number | null) {
  return ts ? new Date(ts * 1000).toLocaleString() : "Not yet";
}

export default function PhoneLink() {
  const [status, setStatus] = useState<LinkStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [phoneName, setPhoneName] = useState("My phone");
  const [pairing, setPairing] = useState<{ uri: string; warning?: string; deviceId?: string; expiresAt?: number } | null>(null);

  const load = () => call("/api/link").then(setStatus, (e) => setError(String(e.message ?? e)));
  useEffect(() => { load(); }, []);

  // While a pairing code is open, watch for the phone to use it; then hide the code (it holds the key).
  useEffect(() => {
    if (!pairing?.deviceId) return;
    const timer = window.setInterval(async () => {
      try {
        const s = await call("/api/link");
        setStatus(s);
        const d = s.devices.find((x) => x.id === pairing.deviceId);
        if (d && !d.pending_until) {
          setPairing(null);
          toast(`${d.name} is linked.`);
        } else if (!d || (pairing.expiresAt && Date.now() / 1000 > pairing.expiresAt)) {
          setPairing(null);
          toast("The pairing code expired before a phone used it. Pair again when you're ready.");
        }
      } catch {
        // Keep the code up; the next check may work.
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [pairing?.deviceId, pairing?.expiresAt]);

  async function run(fn: () => Promise<LinkStatus>) {
    setBusy(true);
    setError(null);
    try {
      const s = await fn();
      setStatus(s);
      return s;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function pair() {
    const s = await run(() => call("/api/link/devices", { method: "POST", body: JSON.stringify({ name: phoneName.trim() || "Phone" }) }));
    if (s?.pairing_uri) setPairing({ uri: s.pairing_uri, warning: s.warning, deviceId: s.device_id, expiresAt: s.expires_at });
  }

  return (
    <section className="card section">
      <div className="card-head"><h2 className="card-title">Phone link</h2></div>
      <div className="card-pad stack">
        <p style={{ margin: 0, color: "var(--text-2)" }}>
          Lets the Voice Studio phone app use this computer to make clips, over your home Wi-Fi.
          It's off unless you turn it on. Every message is encrypted with a key that only a phone you
          pair here has, and the phone can't change these settings.
        </p>
        {error && <ErrorNotice message={error} />}
        {!status ? <Skeleton width="60%" /> : (
          <>
            <label className="consent" style={{ alignItems: "center" }}>
              <input type="checkbox" checked={status.enabled} disabled={busy}
                onChange={(e) => run(() => call("/api/link", { method: "POST", body: JSON.stringify({ enabled: e.target.checked }) }))} />
              <span style={{ fontWeight: 600, color: "var(--text)" }}>Allow linked phones to connect</span>
            </label>
            <div className="rows">
              <Row k="Status">{status.enabled ? (status.running ? `Listening on port ${status.port}` : `Not listening: ${status.error ?? "starting"}`) : "Off"}</Row>
              <Row k="This computer">{status.computer_name}{status.addresses.length ? ` (${status.addresses.join(", ")})` : ""}</Row>
            </div>
            {status.enabled && status.running && (
              <p className="field-help" style={{ margin: 0 }}>
                If Windows asks whether Voice Studio may use private networks, allow it, and don't allow public networks.
              </p>
            )}

            <div>
              <div className="field-label" style={{ marginBottom: 6 }}>Linked phones</div>
              {status.devices.length === 0 ? <p className="list-sub" style={{ margin: 0 }}>None yet.</p> : (
                <div className="rows">
                  {status.devices.map((d) => (
                    <div className="row" key={d.id}>
                      <span className="row-key">{d.name}<span className="list-sub" style={{ display: "block" }}>
                        {d.pending_until ? `Waiting for the phone to use its code (until ${new Date(d.pending_until * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})` : `Last used: ${when(d.last_seen)}`}
                      </span></span>
                      <span className="row-val">
                        <button className="btn btn-sm btn-ghost btn-danger" disabled={busy}
                          onClick={() => window.confirm(`Unlink ${d.name}? It will need a new pairing code to connect again.`) &&
                            run(() => call(`/api/link/devices/${d.id}`, { method: "DELETE" })).then((s) => s && toast(`Unlinked ${d.name}.`))}>
                          Unlink
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {status.enabled && (
              <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
                <label className="field" style={{ flex: "1 1 200px" }}>
                  <span className="field-label">Phone name</span>
                  <input className="input" value={phoneName} maxLength={40} onChange={(e) => setPhoneName(e.target.value)} />
                </label>
                <button className="btn btn-primary" disabled={busy} onClick={pair}>Pair a phone</button>
              </div>
            )}

            {pairing && (
              <div className="stack" style={{ alignItems: "flex-start" }}>
                <Qr text={pairing.uri} />
                <p style={{ margin: 0 }}>
                  In the phone app, open Settings, tap <strong>Link a computer</strong> and scan this code.
                  It contains the phone's key, so don't share it. It works once, for the next 10 minutes,
                  and closes by itself when the phone has linked.
                </p>
                {pairing.warning && <div className="notice">{pairing.warning}</div>}
                <div style={{ display: "flex", gap: 8 }}>
                  <button className="btn btn-sm" onClick={() => navigator.clipboard.writeText(pairing.uri).then(() => toast("Pairing code copied."))}>Copy code instead</button>
                  <button className="btn btn-sm btn-ghost" onClick={() => setPairing(null)}>Close</button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
