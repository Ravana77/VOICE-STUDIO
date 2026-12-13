import { useEffect, useRef, useState } from "react";

// One shared audio element so only one clip plays at a time.
let shared: HTMLAudioElement | null = null;
const subscribers = new Set<() => void>();
function notify() { subscribers.forEach((s) => s()); }

export default function PlayButton({ src, label }: { src: string; label: string }) {
  const [playing, setPlaying] = useState(false);
  const mine = useRef(src);
  mine.current = src;

  useEffect(() => {
    const update = () => setPlaying(!!shared && !shared.paused && shared.dataset.src === mine.current);
    subscribers.add(update);
    return () => { subscribers.delete(update); };
  }, []);

  function toggle() {
    if (!shared) {
      shared = new Audio();
      ["play", "pause", "ended", "error"].forEach((ev) => shared!.addEventListener(ev, notify));
    }
    if (shared.dataset.src === src && !shared.paused) {
      shared.pause();
      return;
    }
    shared.dataset.src = src;
    shared.src = src;
    shared.play().catch(() => notify());
  }

  return (
    <button type="button" className={`play${playing ? " is-playing" : ""}`} onClick={toggle} aria-label={`${playing ? "Pause" : "Play"} ${label}`}>
      {playing ? (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
      ) : (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" /></svg>
      )}
    </button>
  );
}
