# Voice Studio — Testing

Results are recorded per checkpoint. "Cloud" means the Linux development computer
(no GPU); "Laptop" means the owner's Windows RTX 3050 laptop.

## How to run the tests

```bash
cd backend
python -m pip install -r requirements-dev.txt
python -m pytest -q
cd ../frontend && npm ci && npm run build   # type-check + production build
cd ../mobile && npm ci && npm run typecheck && npm test   # phone app (the end-to-end test uses ../.venv)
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

## Mobile app (14 Dec 2026, cloud)

Linux development computer with Node 22 and the backend's `.venv`. No Android SDK, emulator or
phone was available, so nothing below ran on a device.

| Check | Result |
|---|---|
| Backend tests, including 8 phone-link and 9 voice-file tests | 97 passed |
| Encryption compatibility: Python opens a box sealed by the phone code, and the phone code opens one sealed by Python (`shared/test-vectors/link-v1.json`) | Passed |
| Desktop web app type-check and production build (with Phone link settings and voice import/export) | Passed, 349 kB |
| Phone app type-check (`tsc --noEmit`) | Passed |
| Phone library database: voices and consent, collections, clip queue, restart recovery, deletes, newer-version refusal, linked computer | 8 passed |
| Shared code, encryption, `.vsvoice` read/write, helpers | 8 passed |
| End to end: phone link code against the **real backend** over the encrypted link, test-tone engine (`mobile/scripts/link_test_server.py`) | 10 passed |
| …wrong key refused; link settings unreachable from a phone; clock 10 minutes off refused | Passed |
| …second address tried when the first is unreachable | Passed |
| …WAV and MP3 clips made from a phone voice, downloaded and stored | Passed |
| …voice deleted on the computer is sent again automatically | Passed |
| …engine refusal shown as a failed clip; computer off leaves clips waiting; stop | Passed |
| …copying the computer's voice and clip to the phone, and importing the voice file | Passed |
| Screens and controls with Testing Library: Home empty and with clips, Collections (create, duplicate refused), buttons labelled, 48 px tall and inert while busy, checkbox/chips/stepper states, light and dark theme choice | 6 passed |
| Android JavaScript bundle (`expo export --platform android`, Hermes bytecode) | Built, 2.6 MB |
| `npm audit` (desktop web app) | 0 vulnerabilities |
| `npm audit` (phone app, production) | 3 moderate, all in Expo's build tooling (`minimatch` inside `@expo/fingerprint`); the suggested fix is a downgrade to Expo 52. No high or critical |
| Installable Android package (APK) | **Not built**: the Android SDK and Google's Maven repository are on `dl.google.com`, refused by this environment |
| On a phone: recording, camera QR scan, file pickers, share sheet, lock-screen controls, Keystore, light theme | **Not checked** |

## Release candidate 0.2.0 (15 Dec 2026, cloud)

Everything here ran on GitHub's free standard runners or in the cloud development computer.
**Nothing ran on your laptop or your phones**; those checks are listed at the end. Voice samples
are synthetic (Windows' built-in voices and test tones), never personal recordings.

### Android build and packages (`android.yml`, run 49420573135 at commit debd057; final run 49437975947 at commit 315ce62)

| Check | Result |
|---|---|
| Backend tests on Linux | 98 passed, 2 skipped (they need the real models); final run 98 passed, 3 skipped |
| Phone app: type check, ESLint | Passed; ESLint 0 errors, 16 warnings |
| Phone app: Jest | 32 of 32 passed; final run 33 of 33 (one test added for Check now) |
| Android lint (Gradle) | Ran, no errors |
| Debug and release APKs, `scripts/android/verify_apks.py` (zip valid, manifest, version, ABIs, signature with `apksigner`) | 8 of 8 valid |
| Release signature | APK signature scheme v2, Android debug key (certificate SHA-256 `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`). Not a store key |
| Version | 0.2.0; minSdk 24 (Android 7.0), targetSdk 36; version codes arm64-v8a 22, armeabi-v7a 21, x86_64 24, universal 2 |
| Native libraries | Each split carries only its own ABI. The universal APK carries arm64-v8a, armeabi-v7a, x86_64 **and 32-bit x86** (excluding x86 didn't take; harmless, only size) |
| Attach to a draft release | Refused on 14 Dec; worked on 15 Dec. The draft release v0.2.0 holds the final APKs and Windows packages, and GitHub's own checksums of them match the ones in the release notes |

Release APK sizes and SHA-256 of the final run are in [RELEASE_NOTES.md](RELEASE_NOTES.md).

### Android emulator walk-through (`scripts/android/e2e_emulator.py`)

The release `x86_64` APK installed on an Android 14 emulator (API 34, Google APIs, Pixel 6 profile, no camera), linked to a real
Voice Studio backend running on the same runner with the test-tone engine. The driver taps the
real screens through UI Automator and checks what each screen shows.

Results on the final APKs (built by run 49437975947, commit 315ce62), from walk-through runs
49437975947 and 49441994566. Each step below passed in at least one of them; a step that failed
in the other run failed because of the test driver or the emulator (adb dropped typed text once;
the emulator's own launcher kept freezing and its "isn't responding" dialog swallowed taps), not
because of the app. A third run, 49443615308, lost its way at the second step for the same
launcher reason and is not counted. The emulator is a slow, shared cloud machine; these results
show the app's flows work, not how it feels on a phone. Earlier runs on 15 Dec found two real app bugs (fixed, below)
and several test-driver problems (fixed in `scripts/android/e2e_emulator.py`).

| Step | Result |
|---|---|
| Install the release APK and first launch | Passed, home screen in 6.9 s |
| Pairing with a code the computer never started | Refused, with "Your computer didn't accept this phone…" |
| Pairing with the computer's code | Passed; the computer confirmed the phone |
| Copy the computer's voice to the phone | Passed |
| Studio: write a clip, the computer makes it, the audio comes back | Passed |
| Play the clip in the app | Played: the player bar appeared with the clip and its length, and after the 2.1 s clip it stopped and showed Play at 0.0 s (before the fix it replayed endlessly). The automated check misread Android 14's playing state, so this step is judged from the screenshots |
| Lock-screen media controls | Media session and notification registered; the lock screen itself shows them only on a real phone |
| Share the finished clip | Android's share sheet opened with the WAV |
| Computer off: write a clip, it waits, typed text kept | Passed ("Waiting for computer", Home says it can't reach the computer) |
| App restarted while offline keeps the waiting clip | Passed |
| Computer back: the waiting clip finishes once | Passed; made exactly once on the computer |
| Restart keeps clips, voices and the link | Passed |
| Light and dark themes | Passed (screens captured) |
| Screen sizes 720x1280, 1080x2400, 1220x2712 and text at 130 % | Passed (run 49441994566) |
| Record a voice with the emulator's microphone, consent, save | Passed (run 49441994566; the emulator's microphone gives no real voice, so sound isn't judged) |
| Computer removes the phone, phone taps Check now | Passed: the phone says the computer no longer accepts it |
| No app crashes in the crash log | Passed |

Bugs these walk-throughs found and fixed in the app:

- **Check now didn't check.** With nothing to send, the phone made no request and kept showing
  "Connected", even after the computer had removed it. It now asks the computer every time (new
  integration test).
- **A finished clip replayed forever.** On Android the player still meant to play after the end,
  so seeking back to the start played it again. It now pauses first.
- Smaller: Home's empty clip list said "Add a voice" when a voice existed; the computer's own
  screen had a Details button that reopened itself.

Not covered by the emulator: the camera QR scan (the emulator has no camera), real microphone
sound, Keystore hardware, battery savers, and real Wi-Fi between two devices (the emulator
reaches the computer through its own network bridge).


### Windows (`windows-e2e.yml`, clean `windows-latest`, processor only)

Installed from the built installer like a user would, then `setup.ps1 -SpeechEngine -CpuOnly`,
the real models, and the checks in `scripts/qa/`. First full run 49417039040 (commit 5255ede); final run
49437978926 (commit 315ce62, which built the released Windows packages) where two numbers are given.
Run 49427125284 (commit c0938c1) also passed every check.

| Check | Result |
|---|---|
| Installer: install time, Start menu shortcuts | 3.1 s, 5 shortcuts |
| Portable zip | 54 files, 186 KB; installer 2.2 MB |
| `setup.ps1` in the installed app | 2.3 min; final run 2.2 min |
| Backend tests on Windows | 102 passed; final run 103 passed |
| English clone transcribed back by Whisper | Every word matches |
| Voice formats WAV, MP3, FLAC, OGG, WebM, M4A; bad, silent, too short and long samples | All handled as designed |
| Consent required for every new voice | Passed |
| Speaker similarity (ECAPA): sample A vs another sentence of A / vs speaker B | 0.975 / 0.455 |
| Clone of A compared with A / B; clone of B with B / A | 0.961 / 0.410; 0.973 / 0.427 |
| Sinhala standard voice | 7.7 s of speech made in 2.1 s. Whisper small can't transcribe Sinhala (it repeats one word), so whether it's understandable still needs a Sinhala speaker |
| Security: refused cross-site requests, wrong host, oversized uploads, path tricks, phone-link settings unreachable from the network, security headers | All passed |
| Second launch while running | Detects the running app in 0.4 s and opens it |
| Restart keeps voices, clips and settings; clips still play | Passed |
| Uninstall keeps your data, removes the program and its `.venv` | Passed |
| Web interface in a browser (Playwright): Studio, History, Settings, narrow window, keyboard only, no console errors | All passed except making a clip from Studio: the test couldn't find the Voice drop-down by its name, because a drop-down's name included the chosen option. Fixed (each drop-down has its own name); in the final run all 8 steps passed, the MP3 downloaded, no console or page errors |

**Speed on the Windows runner (4 processor cores, 16 GB, no graphics card), compared with 14 Dec:**

| Measure | 14 Dec (0.1.0) | 15 Dec, first run | 15 Dec, final run |
|---|---|---|---|
| Setup with the speech engine | 2 min 24 s | 2.3 min | 2.2 min |
| App start, idle memory | not measured | 3.8 s, 224 MB | 3.9 s, 126 MB |
| English clone, first clip (model load included) | 457 s for 5.8 s of speech | 202 s for 2.6 s, peak 2.3 GB | 140 s for 2.6 s, peak 2.7 GB |
| English clone, model loaded | 235 s | 195 s for 2.7 s, peak 1.7 GB | 129 s for 2.7 s, peak 2.2 GB |
| Sinhala standard voice | 3.1 s of speech in 2.2 s | 2.95 s in 2.0 s, peak 437 MB | 3.0 s in 2.0 s, peak 351 MB |
| List voices / clips | not measured | 0 ms / 10 ms | 0 ms / 0 ms |
| Import / export a voice file | not measured | 203 ms / 16 ms | 202 ms / 16 ms |
| Memory after clips, after unloading the model | not measured | 1.5 GB, 28 MB | 1.6 GB, 36 MB |

English on a processor runs 47 to 78 times slower than real time (the runners vary); that is why the laptop's
graphics card matters. Different sentences make the two days' clip lengths differ.

### Tamil and Hindi (IndicF5, `windows-e2e.yml` indic job)

Samples are Windows' Tamil and Hindi voices where installed, else an English voice. Clips are
transcribed with Whisper and compared with the text (character error rate, lower is better).

| | Before the fix (run 49415769663) | After (run 49421662361, commit f3775f3) |
|---|---|---|
| Tamil from a Tamil sample | Garbled, error rate 4.48 | Error rate 0.056; similarity to its own sample 0.991, to the other 0.444; 355 s |
| Hindi from a Hindi sample | Garbled, error rate 1.39 | Error rate 0.141; similarity 0.987 / 0.442; 287 s |
| Tamil from an English sample | Garbled | Words right (error rate 0.10), but the voice drifts: similarity to its own sample 0.739, to the other 0.881. **The job reports this as failed**, and it's a real limitation, written up in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) |

### On-device speech on ARM64 (`ondevice-bench.yml`, run 49412632002, `ubuntu-24.04-arm`, 4 Neoverse-N2 cores)

A server processor is faster than either phone, so phones will be slower than this.

| Engine | Threads | Short text | Long text | Memory |
|---|---|---|---|---|
| Sinhala (Piper ONNX) | 4 | 0.1 s for 2.4 s of speech | 0.4 s for 9.0 s | about 470 MB |
| Sinhala | 2 | 0.08 of real time | 0.07 of real time | |
| English F5-TTS, 16 steps | 4 | 110 s for 6.8 s | 251 s for 18.5 s | 2.5 to 2.7 GB |
| English F5-TTS, 32 steps | 2 | 281 s for 6.8 s | 711 s for 18.5 s | |

Decision: no speech on the phone in 0.2.0; see [MOBILE_IMPLEMENTATION.md](MOBILE_IMPLEMENTATION.md).

### Summary of 0.2.0 checks

| Area | Result |
|---|---|
| Android build, tests, lint, APK verification | Passed (cloud) |
| Android emulator walk-through | Every step passed in at least one of two runs on the final APKs; playback judged from screenshots (cloud emulator, not a phone) |
| Windows install, cloning, security, restart, uninstall, speed | Passed (cloud, processor only) |
| Windows web interface automation | Passed (final run, Edge 158) |
| Tamil and Hindi from same-language samples | Passed (cloud) |
| Tamil from an English sample keeps the voice | Failed (known limitation) |
| Phone ↔ computer encryption, refused pairing, outside-network refusal, clock skew, duplicates | Passed (tests and emulator) |
| On-device speech | Measured; not built |
| iOS | Not possible here (needs a Mac) |
| Laptop graphics card, real phones | Requires your devices |

## Checks that need your devices

None of these could run in the cloud. Each says what to do and what to look for.

**Laptop (RTX 3050, 16 GB):**

1. Install with `VoiceStudio-0.2.0-windows-setup.exe`, then open Voice Studio from the Start menu. Setup asks for the speech engine; say yes.
2. Settings, Hardware should show the RTX 3050. Make a 2-sentence English clip and note the time; it should be far under the runner's 195 s. If it says it fell back to the processor, the card ran out of memory.
3. Record your own voice in the browser (microphone permission), make a clip, and listen: does it sound like you?
4. Tamil and Hindi need a free Hugging Face account: accept the IndicF5 model terms on its page yourself, paste a read token in Settings beside the engine, then download it.
5. Sinhala: a Sinhala speaker should judge the pronunciation.

**Vivo Y51 (2020, Android 11) and Poco X7 Pro:**

1. Install `VoiceStudio-android-0.2.0-arm64-v8a-release.apk` (allow "Install unknown apps" for your file manager or browser). Android warns that the app is from an unknown developer; that's expected for a debug-key build.
2. On the laptop: Settings, Phone link, turn on "Allow linked phones to connect", tap Pair a phone. On the phone: Settings, tap Link a computer, then Scan the code. Android asks for the camera; allow it.
3. Record a voice (microphone permission), confirm consent, make a clip in Studio, play it with the screen locked, share it to another app.
4. Turn the laptop off, write a clip, turn it back on and open the app: the clip should be made once.
5. On the Vivo, check Settings, Battery for Voice Studio: if clips stop while the screen is off, set it to not restricted.
6. Note anything slow, cut off or hard to tap; the Y51's smaller screen is the one most likely to show it.

Report "passed" only for what you saw on the phone; the emulator results above don't count as a phone test.
