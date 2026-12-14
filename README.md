# Voice Studio

A free, local-first voice cloning and text-to-speech studio for Windows.

Record or upload an **authorised** voice sample, save it as a reusable voice profile, type
any text, and generate speech in that voice on your own computer, with no paid APIs and no
cloud services.

> **Status: development finished; QA next. Not yet tried on the laptop.**
> Real English voice cloning has been run end to end on a clean Windows test computer
> (processor only): the clone was transcribed back word for word. Tamil and Hindi have only
> been run with stand-in weights, and the laptop's graphics card hasn't been measured. See
> [TESTING.md](TESTING.md).

## Features

- Voice library with profiles, collections, search and filters, and a consent confirmation for every new voice
- Microphone recording in the browser, or upload WAV, MP3, FLAC, OGG, WebM or M4A
- Studio: pick a voice, type up to 5,000 characters, adjust speed, quality steps and variation seed
- Background generation with progress and cancel; long text is split at sentence ends and joined
- Play, regenerate, rename, download as WAV or MP3, and delete clips in History
- Runs offline at `http://127.0.0.1:8750` once the model is downloaded; nothing is uploaded

## Languages

| Language | Engine | Status |
|---|---|---|
| English (accents follow the voice sample) | F5-TTS | Built; real model tested on Windows (processor) |
| Tamil, Hindi | IndicF5 (MIT) | Built; real model untested (gated download needs a free Hugging Face account) |
| Sinhala | Dilu standard voice (MIT) | **Experimental, no cloning**: one fixed female voice, runs on Windows. Pronunciation not yet judged by a Sinhala speaker. No open Sinhala cloning model was found |

The F5-TTS model weights are licensed CC-BY-NC-4.0: **personal, non-commercial use only**.

## Target hardware

Windows laptop, NVIDIA RTX 3050 Laptop GPU (4 GB), 16 GB RAM. GPU speed and memory use
haven't been measured yet. If the graphics card runs out of memory, Voice Studio finishes the
clip on the processor and says so.
Run `scripts/check_hardware.ps1` to check yours.

## Run it on Windows

Needs Python 3.10–3.12, Node.js LTS and ffmpeg (`winget install Gyan.FFmpeg`). About 20 GB free disk.

```powershell
powershell -ExecutionPolicy Bypass -File .\setup.ps1 -SpeechEngine   # first time: app, PyTorch CUDA, F5-TTS
powershell -ExecutionPolicy Bypass -File .\download-model.ps1        # once: the speech model, about 1.4 GB
powershell -ExecutionPolicy Bypass -File .\start.ps1                 # opens http://127.0.0.1:8750
```

Without `-SpeechEngine`, the app still runs with a test tone in place of speech. Everything
is installed inside this folder (`.venv`, `models`, `data`); nothing system-wide.

## Documents

- [INSTALLATION.md](INSTALLATION.md): step-by-step setup on Windows, and fixes for common problems
- [THIRD_PARTY_LICENCES.md](THIRD_PARTY_LICENCES.md): models and libraries used, and their licences
- [MODEL_COMPARISON.md](MODEL_COMPARISON.md): which speech models were considered and why F5-TTS was chosen
- [ARCHITECTURE.md](ARCHITECTURE.md): how the app is put together
- [DEVELOPMENT.md](DEVELOPMENT.md): roadmap and milestones
- [TESTING.md](TESTING.md): what has been tested, and where

## Responsible use

Only clone your own voice, voices you have permission to use, licensed samples, or original
synthetic characters. Voice Studio keeps recordings on your computer and never uploads them.
