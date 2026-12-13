import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import { BrandMark, IconHistory, IconHome, IconLibrary, IconMic, IconSettings, IconWave } from "./components/Icons";
import { api } from "./api";
import { useAsync } from "./useAsync";
import Dashboard from "./pages/Dashboard";
import Library from "./pages/Library";
import Record from "./pages/Record";
import Studio from "./pages/Studio";
import History from "./pages/History";
import Settings from "./pages/Settings";
import { Toaster } from "./components/toast";

const NAV = [
  { to: "/", label: "Dashboard", icon: IconHome, end: true },
  { to: "/library", label: "Voice Library", icon: IconLibrary },
  { to: "/record", label: "Add Voice", icon: IconMic },
  { to: "/studio", label: "Studio", icon: IconWave },
  { to: "/history", label: "History", icon: IconHistory },
  { to: "/settings", label: "Settings", icon: IconSettings },
];

export default function App() {
  const health = useAsync(api.health);
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <BrandMark />
          <div>
            <div className="brand-name">Voice Studio</div>
            <div className="brand-sub">Local voice cloning</div>
          </div>
        </div>
        <nav aria-label="Main">
          <div className="nav-label">Workspace</div>
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}>
              <Icon aria-hidden="true" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          {health.error ? (
            <span className="badge badge-warn"><span className="dot" />Backend offline</span>
          ) : (
            <span className="badge badge-ok"><span className="dot" />Running locally</span>
          )}
          <div style={{ marginTop: 8 }}>v{health.data?.version ?? "…"}</div>
        </div>
      </aside>
      <main className="main">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/library" element={<Library />} />
          <Route path="/record" element={<Record />} />
          <Route path="/studio" element={<Studio />} />
          <Route path="/history" element={<History />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <Toaster />
    </div>
  );
}
