# Voice Studio — Testing

Results are recorded per checkpoint. "Cloud" means the Linux development computer
(no GPU); "Laptop" means the owner's Windows RTX 3050 laptop.

## How to run the tests

```bash
cd backend
python -m pip install -r requirements-dev.txt
python -m pytest -q
cd ../frontend && npm ci && npm run build   # type-check + production build
```

## Milestone 2 results (13 Dec 2026, cloud)

| Check | Result |
|---|---|
| Backend unit and API tests (`pytest`) | 16 passed |
| Frontend type-check and production build | Passed |
| App started with `python -m voice_studio`, pages and API answered over HTTP | Passed |
| Settings and collections persist after an app restart | Passed (tests) |
| Requests with a foreign Host header are refused (400) | Passed |
| UI looked at in a real browser | **Not done**: no browser available on the cloud computer |
| `setup.ps1` / `start.ps1` on Windows | **Not tested**: needs the laptop |
| Real speech generation | **Not built yet** (Milestone 4) |

## Milestone 3 results (13 Dec 2026, cloud)

| Check | Result |
|---|---|
| Backend tests | 30 passed |
| Upload of WAV, MP3, FLAC, OGG, WebM (browser recording) and M4A | Passed; each converted to a mono 24 kHz reference |
| Leading and trailing silence trimmed, long samples cut to 15 s | Passed |
| Refused: no consent, under 3 s after trimming, silent, not audio, over 50 MB | Passed |
| Voice edit, collections, sample replacement, delete removes files | Passed |
| Voices and collections survive an app restart | Passed |
| Path tricks in ids (`../`) refused | Passed |
| Browser microphone recording | **Not tested**: needs a real browser and microphone |

## Milestone 4 results (13 Dec 2026, cloud)

| Check | Result |
|---|---|
| Backend tests | 43 passed |
| Generate, poll progress, download WAV and MP3, rename, delete, delete all | Passed (tests) |
| Queue of several jobs, cancel a waiting job and a running job | Passed (tests) |
| Engine error and a crashed worker are reported as failed; next job still runs | Passed (tests) |
| Out of GPU memory falls back to CPU with a note (simulated) | Passed (tests) |
| Jobs left running when the app closed are marked "stopped" on restart | Passed (tests) |
| F5-TTS pipeline end to end on CPU, offline, with **random stand-in weights** | Passed: 12.7 s clip in 81 s at 16 steps (cloud CPU). Output is noise, not speech |
| Same run through the live app over HTTP, then MP3 download (24 kHz mono) | Passed |
| Bug found by that run: loading F5-TTS asked Hugging Face for the vocoder | Fixed: vocoder loads from `models/`; worker runs with `HF_HUB_OFFLINE=1`; covered by a test |
| Frontend type-check and build (Studio, History, engine settings) | Passed |
| Real F5-TTS model and real cloned speech | **Not tested**: huggingface.co is blocked from the cloud computer |
| GPU speed and VRAM on the RTX 3050 (4 GB) | **Not tested**: needs the laptop |
| `setup.ps1 -SpeechEngine`, `download-model.ps1` on Windows | **Not tested**: needs the laptop |
| UI looked at in a real browser | **Not done**: no browser binary on the cloud computer |

## Milestone 5 results (13 Dec 2026, cloud)

| Check | Result |
|---|---|
| Backend tests | 54 passed |
| Long text split at paragraphs and sentences, nothing lost or reordered | Passed (English, Hindi with danda, Tamil) |
| Very long sentence with no punctuation, and one very long word | Passed |
| A 5,000-character script generates and joins (test tone engine) | Passed |
| GPU memory failure partway: CPU retry carries on from the failed part | Passed (simulated) |
| Startup tidy-up removes crash leftovers and keeps real data and unknown files | Passed |
| Clip whose audio file went missing is marked so it can be regenerated | Passed |
| New clips refused with a clear message when the disk is almost full | Passed (simulated) |
| Sinhala | **Not built**: no suitable open model; still research |
