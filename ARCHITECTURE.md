# Voice Studio — Architecture

Status: design (Milestone 1). Nothing here is implemented yet.

## Goals that shape the design

- Runs entirely on one Windows laptop, offline after setup, at zero cost.
- Never crashes the laptop: one model in memory at a time, one generation at a time.
- The speech engine is replaceable without touching the UI or the voice library.
- Voice recordings stay private: the server listens on `127.0.0.1` only.

## Components

```
Browser (http://127.0.0.1:8750)
   │  React + TypeScript (built static files, served by the backend)
   ▼
FastAPI backend (Python 3.11, uvicorn, single process)
   ├── api/            REST endpoints: voices, collections, generations, settings, system
   ├── library/        voice profiles, collections, reference recordings
   ├── audio/          ffmpeg wrapper: decode, resample, trim, normalise, WAV/MP3 export
   ├── jobs/           in-memory queue, one job at a time, progress + cancel
   ├── storage/        SQLite (stdlib sqlite3) + file layout under data/
   └── engines/        speech engine adapters
         ├── base.py         SpeechEngine interface
         ├── f5.py           F5-TTS / IndicF5 adapter (first engine)
         └── mock.py         silent/tone engine for tests and UI work without a GPU
                │
                ▼
     Inference worker process (spawned by jobs/, owns the GPU)
```

### Why a separate inference process

If a model runs out of GPU memory or crashes, only the worker dies. The API reports a clear
error ("Not enough GPU memory, try CPU mode or shorter text") and restarts the worker.
The worker also unloads the model after an idle timeout to give VRAM back.

### Engine interface (sketch)

```python
class SpeechEngine(Protocol):
    id: str                      # "f5-en", "indicf5"
    def info(self) -> EngineInfo: ...            # languages, licence, sample rate, settings it supports
    def load(self, device: str) -> None: ...     # "cuda" | "cpu"
    def unload(self) -> None: ...
    def synthesize(self, text: str, ref_wav: Path, ref_text: str,
                   language: str, settings: dict,
                   progress: Callable[[float], None]) -> tuple[np.ndarray, int]: ...
```

The UI only shows settings an engine declares in `info()` (for F5: speed, and steps as a
quality/speed trade-off). No fake sliders.

Engine selection is by language: the voice's language and the requested language pick the
engine (English → `f5-en`, Tamil/Hindi → `indicf5`, Sinhala → experimental, off by default).

## Data model (SQLite)

- `voices`: id, name, description, language, accent, gender_label, ref_text, consent_confirmed_at, created_at, updated_at
- `voice_recordings`: id, voice_id, original_path, reference_path, duration_s, sample_rate
- `collections`, `voice_collections` (many-to-many)
- `generations`: id, voice_id, engine_id, text, language, settings_json, wav_path, duration_s, status, error, created_at
- `settings`: key/value

Original uploads are kept untouched so profiles can be rebuilt when the engine changes.

## File layout on the laptop

```
voice-studio/
  data/                    (git-ignored, private)
    app.db
    voices/<voice-id>/original.<ext>
    voices/<voice-id>/reference.wav      (mono, 24 kHz, trimmed, normalised)
    generations/<id>.wav
    exports/<id>.mp3                      (made on demand)
  models/                  (git-ignored; HF_HOME points here, nothing goes to C:\Users\...\.cache)
  .venv/                   (project-local Python)
```

## Audio pipeline

1. Upload or browser recording (WebM/Opus, WAV, MP3, M4A, FLAC accepted; 50 MB cap).
2. ffmpeg decodes, converts to mono 24 kHz WAV, trims silence, loudness-normalises.
3. Reference length checked: 5–15 s recommended, 3 s minimum, longer clips trimmed.
4. The user types (or later, auto-transcribes) the exact words in the clip; F5-style models need this.
5. Output saved as 24 kHz 16-bit WAV; MP3 made with ffmpeg on download.

## Security and consent

- Bind to `127.0.0.1` only; no LAN exposure unless a setting is changed deliberately.
- Every new voice requires ticking an authorisation statement (own voice, permission, licensed, or synthetic).
- Uploads validated by content (ffprobe), not file extension; size limits enforced.
- Deleting a voice removes its recordings from disk, not only the database row.
- No telemetry, no uploads. Model downloads happen only in an explicit setup step.

## Memory and storage estimates (documented, not yet measured)

| Item | Disk | RAM | VRAM |
|---|---|---|---|
| Python venv with PyTorch CUDA build | 5–6 GB | — | — |
| F5-TTS v1 base checkpoint + vocoder | ~1.4 GB | ~2–3 GB while loaded | est. 2–3 GB fp16 |
| IndicF5 checkpoint | ~1.6 GB | ~2–3 GB while loaded | est. 2–3 GB fp16 |
| Node (dev only) + frontend deps | ~0.5 GB | — | — |
| Audio: WAV 24 kHz mono | ~2.9 MB per minute | — | — |
| Audio: MP3 128 kbps | ~1 MB per minute | — | — |

Recommended free disk before setup: **20 GB**. Only one model is loaded at a time, so peak
RAM should stay well under the laptop's 16 GB. VRAM figures are the key unknown and will be
measured in Milestone 4 before any claim is made.

## Decisions log

| Decision | Choice | Reason |
|---|---|---|
| Backend | Python + FastAPI | Every TTS model is Python/PyTorch; FastAPI is light and typed |
| Database | SQLite via stdlib `sqlite3` | Zero setup, one file, enough for one user |
| Frontend | React + TypeScript + Vite, built to static files | Rich audio UI; served by the backend so the user runs one command |
| Inference | Separate worker process | OOM or crash can't take down the app |
| First engine | F5-TTS family | Fits 4 GB, covers English (F5) and Tamil/Hindi (IndicF5) |
| Audio tools | ffmpeg | Free, handles every browser format and MP3 export |
| Port | 8750 | Uncommon, avoids clashes with dev servers |
