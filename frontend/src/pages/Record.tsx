import { IconMic, IconShield } from "../components/Icons";
import { EmptyState, PageHeader } from "../components/ui";

export default function Record() {
  return (
    <div className="page">
      <PageHeader title="Record Voice" subtitle="Capture a clean 5 to 15 second sample to create a reusable voice." />
      <div className="grid grid-2">
        <div className="card">
          <EmptyState icon={<IconMic />} title="Recording is being built">
            Microphone recording and file upload are the next development step. Nothing is recorded or uploaded yet.
          </EmptyState>
        </div>
        <div className="card card-pad">
          <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 10 }}>
            <IconShield width={20} height={20} style={{ color: "var(--teal)" }} />
            <h2 className="card-title">Only clone voices you're allowed to</h2>
          </div>
          <p style={{ color: "var(--text-2)", margin: "0 0 10px" }}>Voice Studio accepts:</p>
          <ul style={{ color: "var(--text-2)", margin: 0, paddingLeft: 18, lineHeight: 1.9 }}>
            <li>Your own voice</li>
            <li>Voices you have clear permission to use</li>
            <li>Licensed voice samples</li>
            <li>Original synthetic characters</li>
          </ul>
          <p style={{ color: "var(--text-3)", margin: "14px 0 0", fontSize: 12.5 }}>
            Recordings stay on this computer. You'll confirm permission each time you add a voice.
          </p>
        </div>
      </div>
    </div>
  );
}
