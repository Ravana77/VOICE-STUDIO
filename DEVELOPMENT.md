# Voice Studio — Development Roadmap

Work happens in checkpoints of roughly 30 minutes. At each checkpoint the work is committed
and pushed to the development branch, and development pauses until the owner approves the
next interval. `main` only receives work that has been verified.

## Branches

- `main`: stable, verified releases only.
- `claude/project-thread-plzols`: current development branch.

## Milestones

### Milestone 1 — Feasibility and environment audit ✅
- Repository access verified (private repo, push access).
- Model research and comparison: `MODEL_COMPARISON.md`.
- Architecture and storage/memory estimates: `ARCHITECTURE.md`.
- Hardware check script for the laptop: `scripts/check_hardware.ps1`.
- **Open item:** owner runs the hardware script and shares the result (VRAM, free disk, driver/CUDA).

### Milestone 2 — Application foundation ✅ (tested in the cloud; Windows scripts untested)
- Backend skeleton: FastAPI app, config, SQLite schema and migrations, data folders.
- `mock` speech engine so the whole app works and is testable without a GPU.
- Frontend skeleton: Vite + React + TypeScript, dark design system, navigation
  (Dashboard, Voice Library, Record, Studio, History, Settings).
- Backend serves the built frontend; one start command.
- Tests: pytest for the API and database; frontend type-check and build.
- **Done when:** app starts locally, pages load, tests pass in the cloud dev environment.

### Milestone 3 — Voice library and recording ✅ (tested in the cloud)
- Upload, browser microphone recording (start/stop/playback/retake), validation with ffprobe.
- Reference processing with ffmpeg (mono 24 kHz, trim, normalise), length checks.
- Voice profiles: create, edit, delete (removes files), collections, consent confirmation.
- **Done when:** profiles survive an app restart; API tests cover create/edit/delete and bad files.

### Milestone 4 — Speech generation ✅ built and tested in the cloud; laptop test pending
- Inference worker process and job queue with progress and cancel.
- F5-TTS adapter for English. Model download script into `models/` (run by the owner).
- Generate, play, regenerate, download WAV and MP3; generation history.
- Measure on the RTX 3050: peak VRAM, speed, quality. Record real numbers in `TESTING.md`.
- Add IndicF5 for Tamil and Hindi once English works. *(Not started: moved after the laptop test.)*
- Cloud status: worker, queue, cancel, CPU fallback, Studio and History pages, WAV/MP3 download are
  built and tested. F5-TTS was run end to end with stand-in random weights (Hugging Face is blocked
  from the cloud computer), so no real speech has been heard yet.
- **Done when:** the owner generates speech in a saved voice on the laptop, offline.

### Milestone 5 — Quality and reliability ✅ (tested in the cloud)
- Long text splitting, interrupted jobs, restart recovery, low-VRAM fallback to CPU with a clear message.
- Format tests, cleanup on delete, idle model unloading.
- Sinhala experiment (clearly labelled, off by default). *(Not built: no model to experiment with yet; see MODEL_COMPARISON.md.)*
- Done: sentence-aware long text splitting, CPU retry that keeps finished parts, startup tidy-up,
  missing-audio detection, low-disk refusal, guarded WAV writing.

### Milestone 6 — Windows install and release ✅ built and tested on a Windows test machine (release not published)
- `setup.ps1` (project-local venv, PyTorch CUDA or CPU wheel, ffmpeg via winget on request), `start.ps1`,
  `Voice Studio.cmd`, `download-model.ps1 [f5-en|indicf5|dilu-si]`.
- `INSTALLATION.md`, `THIRD_PARTY_LICENCES.md`, `scripts/make_release.py` (zip with prebuilt interface).
- `.github/workflows/windows-e2e.yml`: real Windows run of setup, tests, model download, app start and
  real F5-TTS speech, checked by transcription. Triggered by editing `.github/windows-e2e-trigger`.
- Still to do: QA phase, then one release in GitHub Releases, after the owner's go-ahead.

### Also added after Milestone 5
- IndicF5 engine for Tamil and Hindi; Dilu Sinhala standard voice (experimental, no cloning).
- Studio picks the language first, then the best ready engine; Ctrl+Enter generates.
- Cross-site request protection; UTF-8-safe console output on Windows.
- Falls back to the next free port when 8750 is reserved; reads voice samples without TorchCodec.
- Windows test (14 Dec): real English clone generated and transcribed word for word; Sinhala works.

## What can and can't be verified where

| Thing | Cloud dev environment | Owner's laptop |
|---|---|---|
| Backend, database, API tests | ✅ | ✅ |
| Frontend build and UI | ✅ | ✅ |
| ffmpeg processing | ✅ | ✅ (needs ffmpeg installed) |
| Real speech generation on processor | ✅ Windows test machine (English, Sinhala) | ✅ |
| Real speech generation on GPU | ❌ no GPU | ✅ |
| VRAM and speed numbers | ❌ | ✅ |

Everything except the graphics card, the microphone and the look of the interface in a
browser has been tested in the cloud or on the Windows test machine. Those need the laptop.

## Usage and cost rules for development

- No paid APIs, hosting, GPU rental or subscriptions.
- No scheduled or unattended jobs.
- The development assistant can't read the Claude usage meter; the owner checks
  Settings > Usage at each checkpoint.

## Project layout

```
backend/voice_studio/   FastAPI app: config, db (SQLite + migrations), settings, api/
  audio.py, library.py  sample validation and conversion (ffmpeg), voice files on disk
  engines/              speech engine interface, F5-TTS adapter, test tone, test-only engines
  worker.py, jobs.py    separate inference process and the job queue that drives it
  models.py             python -m voice_studio.models list | download f5-en
backend/tests/          pytest suite (tests/tools/fake_f5_models.py builds stand-in model files)
frontend/src/           React + TypeScript UI (pages/, components/, styles.css design system)
setup.ps1, start.ps1    Windows setup (-SpeechEngine adds PyTorch CUDA + F5-TTS) and start
download-model.ps1      fetch the F5-TTS model into models/ (about 1.4 GB, once)
scripts/                helper scripts (hardware check)
```

Development mode: run `python -m voice_studio --no-browser` (with `PYTHONPATH=backend`) and
`npm run dev` in `frontend`; Vite on port 5173 forwards `/api` to the backend on 8750.
