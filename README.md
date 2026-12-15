# Voice Studio

A free, local-first voice cloning and text-to-speech studio for Windows, with a companion
phone app.

This repository holds both apps:

| Folder | What it is | Status |
|---|---|---|
| `backend/`, `frontend/` | The Windows app: speech engines, API and web interface | 0.2.0 release candidate; full QA run on a clean Windows computer in the cloud |
| `mobile/` | The phone app (Android first, iOS from the same code), React Native with Expo | 0.2.0 APKs built and walked through on an Android emulator; **not yet run on a real phone** |
| `shared/` | TypeScript used by both interfaces: data types, limits, languages, voice-file and phone-link formats | In use by both |

Record or upload an **authorised** voice sample, save it as a reusable voice profile, type
any text, and generate speech in that voice on your own computer, with no paid APIs and no
cloud services.

> **Status: 0.2.0 release candidate, tested in the cloud only.**
> On a clean Windows computer (processor only) the installer, English cloning, Tamil, Hindi,
> Sinhala, the web interface, security checks and restart were all run; on an Android emulator
> the phone app paired with a real Voice Studio backend and made clips. Nothing has run yet on
> your laptop's graphics card or on a real phone. See [TESTING.md](TESTING.md) and
> [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## Features

- Voice library with profiles, collections, search and filters, and a consent confirmation for every new voice
- Microphone recording in the browser, or upload WAV, MP3, FLAC, OGG, WebM or M4A
- Studio: pick a voice, type up to 5,000 characters, adjust speed, quality steps and variation seed
- Background generation with progress and cancel; long text is split at sentence ends and joined
- Play, regenerate, rename, download as WAV or MP3, and delete clips in History
- Runs offline at `http://127.0.0.1:8750` once the model is downloaded; nothing is uploaded
- Export a voice as a `.vsvoice` file and import it on another computer or phone
- Phone link (off by default): pair a phone with a QR code, then make clips from the phone over
  your home Wi-Fi, end-to-end encrypted

## Phone app

Built and checked on an Android emulator, not yet on a real phone:

- Its own voice library: record, choose a sound file or import a voice file; collections, search, edit, export, delete
- Studio: write clips on the phone; Voice Studio on your computer makes them over your home Wi-Fi
- Clips written while the computer is off wait and are sent later, once each; finished clips play offline
- Player with lock-screen controls, share or save, rename, make again, stop
- Pair by QR code or pasted code; the computer must start pairing, the code expires after 10 minutes, and either side can unlink
- Browse and copy the computer's voices and clips; dark and light themes

Download the APK for your phone from the release (most phones: `arm64-v8a`); see
[INSTALLATION.md](INSTALLATION.md). The phone does not make speech by itself in 0.2.0; why,
with measurements, is in [MOBILE_IMPLEMENTATION.md](MOBILE_IMPLEMENTATION.md). Not built:
iOS packages (need a Mac), background sending, and reaching the computer away from home.
Details: [MOBILE.md](MOBILE.md) and [MOBILE_PARITY.md](MOBILE_PARITY.md).

## What runs where

| Where | What |
|---|---|
| On the phone, offline | The voice library, recording, collections, search, writing clips, playing and sharing finished clips |
| On your computer (the phone needs it on the same Wi-Fi) | Making speech: every clip, from the phone or the web app, is made by Voice Studio on your computer |
| External services, only when you start them | Downloading the speech models once (Hugging Face) and the install packages (Python, PyTorch, npm). No account, telemetry or upload of voices; see [SECURITY.md](SECURITY.md) |

## Languages

| Language | Engine | Status |
|---|---|---|
| English (accents follow the voice sample) | F5-TTS | Built; real model tested on Windows (processor) |
| Tamil, Hindi | IndicF5 (MIT) | Real model tested on Windows (processor) with Tamil and Hindi samples; the model download needs a free Hugging Face account. Cloning from an English sample keeps the voice less well |
| Sinhala | Dilu standard voice (MIT) | **Experimental, no cloning**: one fixed female voice, runs on Windows. Pronunciation not yet judged by a Sinhala speaker. No open Sinhala cloning model was found |

The F5-TTS model weights are licensed CC-BY-NC-4.0: **personal, non-commercial use only**.

## Target hardware

Windows laptop, NVIDIA RTX 3050 Laptop GPU (4 GB), 16 GB RAM. GPU speed and memory use
haven't been measured yet. If the graphics card runs out of memory, Voice Studio finishes the
clip on the processor and says so.
Run `scripts/check_hardware.ps1` to check yours.

## Run it on Windows

Easiest: run `VoiceStudio-0.2.0-setup.exe` from the release ([INSTALLATION.md](INSTALLATION.md)). From source:
needs Python 3.10–3.13 (tested with 3.11), Node.js LTS and ffmpeg (`winget install Gyan.FFmpeg`). About 20 GB free disk.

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
- [MOBILE.md](MOBILE.md): the phone app: design, security, building and limitations
- [MOBILE_PARITY.md](MOBILE_PARITY.md): every desktop feature and its phone equivalent
- [MOBILE_IMPLEMENTATION.md](MOBILE_IMPLEMENTATION.md): how the phone app works, and why it doesn't make speech itself yet
- [DESKTOP_MOBILE_INTEGRATION.md](DESKTOP_MOBILE_INTEGRATION.md): pairing, the encrypted link and what moves between them
- [SECURITY.md](SECURITY.md) and [PRIVACY.md](PRIVACY.md): every network connection, and where your voices stay
- [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md): what doesn't work yet, and what needs your laptop and phones
- [CHANGELOG.md](CHANGELOG.md) and [RELEASE_NOTES.md](RELEASE_NOTES.md): what changed in 0.2.0

## Responsible use

Only clone your own voice, voices you have permission to use, licensed samples, or original
synthetic characters. Voice Studio keeps recordings on your computer and never uploads them.
The phone app sends a voice sample only to your own linked computer, encrypted, when you make a clip.
