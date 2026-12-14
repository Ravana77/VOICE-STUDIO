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
- `generations`: id, voice_id, engine_id, text, language, settings_json, wav_path, duration_s, status, error, created_at, request_id
- `voices.request_id` and `generations.request_id` (database version 3) hold the phone's request id under a unique index, so a request the phone sends twice after a lost reply returns the first result instead of a second voice or clip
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
2. ffmpeg decodes, converts to mono 24 kHz WAV and trims silence; loudness is evened out in numpy
   (RMS -20 dBFS, peak -1 dBFS). ffmpeg's loudnorm was dropped because it hung on some FLAC files.
3. Reference length checked: 5–12 s recommended, 3 s minimum; longer clips are cut at the last pause before 12 s (F5-TTS would otherwise cut them itself without adjusting the words) and the app says so.
4. The user types (or later, auto-transcribes) the exact words in the clip; F5-style models need this.
5. Text over 500 characters is split at paragraph and sentence ends (`text.py`), each part is
   generated in turn and joined with short pauses (`synth.py`). Progress counts parts; a GPU
   memory failure retries on the CPU from the part that failed.
6. Output saved as 24 kHz 16-bit WAV; MP3 made with ffmpeg on first download and cached.
7. On startup, leftovers from a crash (temporary files, clips or voice folders with no database
   entry) are removed, but only inside the app's data folder and only names the app itself uses.

## Security and consent

- Bind to `127.0.0.1` only; no LAN exposure unless a setting is changed deliberately.
- The phone link is that deliberate setting: off by default, it opens a second port (8751) that
  accepts only encrypted requests from paired phones. See "Phone app and phone link" below.
- Requests that change anything are refused when a browser marks them as coming from another
  website (Origin / Sec-Fetch-Site), so a web page can't add voices or start downloads behind your back.
- Hugging Face tokens for gated downloads are used once and never stored, logged or returned.
- Every new voice requires ticking an authorisation statement (own voice, permission, licensed, or synthetic).
- Uploads validated by content (ffprobe), not file extension; size limits enforced.
- Deleting a voice removes its recordings from disk, not only the database row.
- No telemetry, no uploads. Model downloads happen only when the owner asks (script or Settings button).
- The inference worker runs with `HF_HUB_OFFLINE=1` and loads every model file by path from `models/`.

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

## Phone app and phone link

The phone app (`mobile/`) keeps its own library and sends clips to be made by the computer.
Full design: [MOBILE.md](MOBILE.md).

- `voice_studio/phone_link.py`: pairing store (`data/phone_link.json`, at most 8 phones, a random
  32-byte key each) and a second Uvicorn server on `0.0.0.0:8751`, started only when the link is on.
  It serves `POST /link/v1` and `GET /link/hello`, nothing else.
- Pairing: "Link a phone" makes a new device entry with a random key and shows it as a QR code.
  The entry is pending until the phone's first good request and expires 10 minutes after it was
  made; the web app closes the code when the phone links or the code expires. Requests from
  addresses outside the local network (private, link-local, loopback and VPN ranges) are refused.
  The link's on/off state is kept in `data/phone_link.json` and restored when the app restarts.
- Envelope: 24-byte nonce + NaCl secretbox of a frame (4-byte header length, JSON header, body).
  The header carries method, path, timestamp, a request id and multipart details.
- Checks: unknown phone or failed decryption gets 401; a reused request id or a clock more than 5
  minutes off is refused; only `/api/...` paths are forwarded, never `/api/link`, the docs or the
  schema. Accepted requests are forwarded in-process (httpx ASGI transport) to the normal API, so
  every API check still applies.
- `voice_studio/voice_package.py`: `.vsvoice` voice files (zip with `manifest.json` and the
  sample; 60 MB and 8 entries at most; consent date carried). Import requires the consent box again.
- `shared/test-vectors/link-v1.json`: sealed by both PyNaCl and tweetnacl, opened by the other, in tests.

## Decisions log

| Decision | Choice | Reason |
|---|---|---|
| Backend | Python + FastAPI | Every TTS model is Python/PyTorch; FastAPI is light and typed |
| Database | SQLite via stdlib `sqlite3` | Zero setup, one file, enough for one user |
| Frontend | React + TypeScript + Vite, built to static files | Rich audio UI; served by the backend so the user runs one command |
| Inference | Separate worker process | OOM or crash can't take down the app |
| First engine | F5-TTS family | Fits 4 GB, covers English (F5) and Tamil/Hindi (IndicF5) |
| IndicF5 network | F5-TTS 1.x code with the first release's settings (no text padding mask, position encoding on one head) | IndicF5 was trained on the first release; the 1.x defaults load the same weights but garble the speech |
| Audio tools | ffmpeg | Free, handles every browser format and MP3 export |
| Port | 8750 | Uncommon, avoids clashes with dev servers |
| Freeing memory | Stop the worker process | The only way to be sure every byte of GPU memory is returned |
| Long text | Split in Voice Studio, not only in the engine | Real progress, flat memory, and a CPU retry that keeps finished parts |
| Cloud testing of F5-TTS | Random stand-in weights (`tests/tools/fake_f5_models.py`) | Hugging Face is blocked there; checks the wiring and timing, not the voice |
| Phone app | React Native + Expo, own library, speech made on the computer | Shares TypeScript with the web app; native recording, playback, keys and files; models too large for phones |
| Phone to computer | Encrypted requests over plain HTTP on the home network | No certificates to manage on a home PC; NaCl secretbox gives secrecy and integrity; no cloud relay |
| Moving voices | `.vsvoice` file | Works by any transfer the owner picks, with no server or account |
| Speech on the phone | Not in 0.2.0 | Cloning measured at 14 to 40 times slower than real time on a 4-core ARM64 server; the Sinhala voice would be fast enough (see MOBILE_IMPLEMENTATION.md) |
