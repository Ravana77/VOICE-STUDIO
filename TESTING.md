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

## After Milestone 5 (14 Dec 2026, cloud)

| Check | Result |
|---|---|
| Backend tests | 75 passed |
| IndicF5 Tamil and Hindi, with stand-in random weights | Loads and generates (Tamil 4.7 s of audio in 55 s, Hindi 3.6 s in 46 s, processor) |
| Sinhala standard voice: Sinhala text turned into sounds by the bundled espeak-ng | Passed |
| Cross-site requests from other web pages refused | Passed (9 tests) |
| Port 8750 taken: app moves to the next free port and `start.ps1` finds it | Passed |
| English engine with TorchCodec unable to load | Passed (reads the voice sample with soundfile) |
| Release zip: 50 files, 158 KB, no data, recordings or model weights | Passed |
| Interface in a real browser, microphone recording | **Not checked**: no browser here |

## Real Windows test (14 Dec 2026, GitHub Actions `windows-latest`, processor only)

The workflow `.github/workflows/windows-e2e.yml` installs Voice Studio on a clean Windows
computer with the same scripts the owner will use, downloads the **real** models, starts the
app with `start.ps1` and drives it through its API with `scripts/e2e_check.py`. The voice
sample is a 5.3 s clip made with Windows' built-in voice. Run 49242413143, commit fe22b40.

| Step | Result |
|---|---|
| `setup.ps1 -SpeechEngine -CpuOnly` on Windows PowerShell 5.1 | Passed, 2 min 24 s |
| Backend tests on Windows | 75 passed |
| `download-model.ps1` English (F5-TTS) and Sinhala (Dilu) | Passed |
| App start with `start.ps1` | Passed |
| English clone, 32 quality steps, seed 1234 | **5.8 s of speech**, 24 kHz mono, 457 s including model load |
| Whisper transcript of the clone | "Good morning. Voice Studio is running on Windows and this sentence was generated from a saved voice." (every word matches) |
| Second English clip, model already loaded | 235 s |
| MP3 download | Passed (117 KB) |
| Sinhala standard voice | 3.1 s of speech in 2.2 s |

The test machine has no graphics card, so these times are processor times on a small
cloud computer. The laptop's RTX 3050 should be far quicker; that and its memory use are
still to be measured on the laptop.

Problems the Windows test found and fixed: torchaudio's TorchCodec needs FFmpeg DLLs that
normal FFmpeg installs don't have, so the English engine failed to read voice samples
(fixed: samples are read with soundfile); and a Windows console can't print Tamil or Hindi
(fixed: console output is UTF-8 safe).
