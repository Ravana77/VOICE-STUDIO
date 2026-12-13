# Voice Studio

A free, local-first voice cloning and text-to-speech studio for Windows.

Record or upload an **authorised** voice sample, save it as a reusable voice profile, type
any text, and generate speech in that voice on your own computer, with no paid APIs and no
cloud services.

> **Status: Milestone 2 (foundation) done.** The app starts and its pages, settings and collections work.
> Voice recording comes in Milestone 3 and real speech generation in Milestone 4.

## Planned features

- Voice library with profiles, collections and consent confirmation
- Microphone recording and file upload
- Text-to-speech studio with saved voices
- WAV and MP3 download, generation history
- Runs offline at `http://127.0.0.1:8750` after setup

## Languages (planned, not yet tested)

| Language | Plan | Status |
|---|---|---|
| English (incl. Indian and Sri Lankan accents via the reference clip) | F5-TTS | Planned |
| Tamil, Hindi | IndicF5 | Planned |
| Sinhala | Experimental only; no suitable open cloning model yet | Research |

## Target hardware

Windows laptop, NVIDIA RTX 3050 Laptop GPU (4 GB expected, to be confirmed), 16 GB RAM.
Run `scripts/check_hardware.ps1` to check yours.

## Run it on Windows

Needs Python 3.10–3.12 and Node.js LTS installed.

```powershell
powershell -ExecutionPolicy Bypass -File .\setup.ps1   # first time only
powershell -ExecutionPolicy Bypass -File .\start.ps1   # opens http://127.0.0.1:8750
```

## Documents

- [MODEL_COMPARISON.md](MODEL_COMPARISON.md): which speech models were considered and why F5-TTS was chosen
- [ARCHITECTURE.md](ARCHITECTURE.md): how the app is put together
- [DEVELOPMENT.md](DEVELOPMENT.md): roadmap and milestones
- [TESTING.md](TESTING.md): what has been tested, and where

## Responsible use

Only clone your own voice, voices you have permission to use, licensed samples, or original
synthetic characters. Voice Studio keeps recordings on your computer and never uploads them.
