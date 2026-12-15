# Voice Studio for phones

The phone app is the `mobile/` folder of this repository. Android comes first. iOS uses the same
code, but it hasn't been built here (see [Known limitations](#known-limitations)).

> **Status: 0.2.0, built and walked through on an Android emulator, not yet run on a real phone.**
> The release workflow builds checked APKs for `arm64-v8a`, `armeabi-v7a`, `x86_64` and a
> universal one, runs the unit tests, lint and type check, then installs the app on an Android
> emulator and walks it through pairing, clips, offline queuing, themes and screen sizes against a
> real Voice Studio backend. The camera, microphone quality, Keystore on real hardware, battery
> savers and the speed of the Vivo Y51 and Poco X7 Pro can only be checked on the phones; see
> [TESTING.md](TESTING.md#checks-that-need-your-devices).

## What it does

- **Voices on the phone.** Record a sample with the read-aloud sentence, choose a sound file, or
  open a `.vsvoice` voice file exported from the computer. Every new voice needs the same
  permission confirmation as on the computer. Edit, search, filter by language or collection,
  play the sample, replace it, export it, delete it.
- **Collections.** Create, rename and delete them, the same as on the computer.
- **Studio.** Pick a voice, language and engine, type up to 5,000 characters, adjust the engine's
  settings and choose WAV or MP3. The clip is made by Voice Studio **on your own computer**,
  over your home Wi-Fi, and the finished audio is saved on the phone.
- **Works without the computer.** Voices and finished clips live on the phone and play offline.
  Clips you write while the computer is off wait as "Waiting for computer" and are sent next time
  the app is open and can reach it. Nothing needs a server or an account.
- **Clips.** Progress, stop, make again, rename, share or save (share sheet), delete. A player
  bar sits above the tabs, playback continues when the screen locks, and the phone's own media
  controls (notification shade, lock screen) show play and pause.
- **Your computer's library.** Browse the computer's voices, clips and engines from the phone,
  and copy any of them to the phone.
- **Dark and light themes**, following the phone unless you choose one.

## Architecture

```
Phone (React Native + Expo)                         Computer (existing Voice Studio)
┌─────────────────────────────────┐                ┌───────────────────────────────────┐
│ Screens (bottom tabs + stack)   │                │ Web app (React) on 127.0.0.1:8750  │
│ state/app.tsx: queue, link      │                │ FastAPI API ─ worker process ─ TTS │
│ db/ (expo-sqlite)  files/ (FS)  │   encrypted    │                                     │
│ link/client.ts  ─────────────── │ ─ HTTP on LAN ─▶ Phone link listener :8751 (opt-in)  │
│ link/queue.ts                   │  (secretbox)   │  decrypt ▶ check ▶ forward in-process│
└─────────────────────────────────┘                └───────────────────────────────────┘
          shared/ (TypeScript used by both the web app and the phone app)
```

- **The phone is a full app with its own library**, not a remote control. Its SQLite database
  holds voices, collections, clips (finished and queued), the linked computer and preferences.
  Audio files are in the app's private documents folder.
- **Speech is made on the computer.** The speech models need PyTorch, a 1.3 GB model and ideally
  an NVIDIA graphics card. Nothing comparable runs on a phone today, so the phone sends the job
  to the computer instead of replacing the AI engines with something else.
- **The phone link** is a second, opt-in listener in the desktop backend
  (`backend/voice_studio/phone_link.py`). It accepts one encrypted request type and forwards it
  inside the process to the normal API, so the phone gets exactly the computer's features and
  checks, with no second copy of the logic.
- **The clip queue** (`mobile/src/link/queue.ts`) records every step in the database first:
  waiting, sending, making, done or failed. Closing the app, losing Wi-Fi or switching the
  computer off pauses the work; it carries on the next time the app is open. Each phone voice is
  sent to the computer once and reused; if it was deleted there, it's sent again.
- **Voice files (`.vsvoice`)** are a zip with `manifest.json` and the sample. Both apps read and
  write them (`backend/voice_studio/voice_package.py`, `mobile/src/files/vsvoice.ts`), so voices
  can move between phones and computers by any means the user picks, with no server.
- **Shared code** (`shared/src`): API data types, languages and read-aloud sentences, limits,
  formatting helpers, the voice-file format and the phone-link frame and pairing code. The
  desktop web app now imports these too.

### Technology choice

| Option | Verdict |
|---|---|
| **React Native + Expo (chosen)** | Same language (TypeScript) and UI library (React) as the desktop web app, so types and logic are shared directly. Native modules for recording, playback with lock-screen controls, SQLite, secure key storage, camera QR scanning, file pickers and the share sheet. One codebase for Android and iOS. Free and open source; builds can be done locally without paid services. |
| Flutter | Strong UI toolkit, but Dart shares no code with the TypeScript desktop app, so every type, limit and format would be written twice. |
| Native Kotlin + Swift | Best platform fit, but two separate apps to build and keep in step with the desktop, and no shared code. |
| WebView wrapper / PWA | Ruled out by the brief, and couldn't record reliably in the background, store keys in the Keystore or show lock-screen controls. |

Versions: Expo SDK 58, React Native 0.88, React 19.3, TypeScript 6, React Navigation 7.

### Navigation

Bottom tabs: **Home**, **Voices**, **Studio**, **Clips**, **Settings**. Pushed screens: Voice
(details), Add a voice, Edit voice, Collections, Link a computer, Your computer. The player bar
sits above the tab bar while something is playing.

### Storage

| What | Where |
|---|---|
| Library database | `voice-studio.db` (expo-sqlite, WAL), schema version 1 with migrations; a library from a newer app version is refused instead of damaged |
| Voice samples | `library/voices/<id>/sample.<ext>` in the app's private documents folder |
| Clips | `library/clips/<id>.wav` or `.mp3` |
| Link key | Android Keystore / iOS Keychain (expo-secure-store), this device only |
| Exports | Written to the cache only for the share sheet, deleted a minute later |

Writes go to a `.part` file and are renamed, so a crash never leaves half a file under the real
name. Before saving audio the app checks free space and keeps 200 MB free for the phone itself.

### Permissions

| Permission | Why | When it's asked |
|---|---|---|
| Microphone | Recording a voice sample | First time you tap record |
| Camera | Scanning the pairing code | First time you tap Scan (you can paste the code instead) |
| Local network (iOS) | Reaching your computer | First connection |

Storage permissions are blocked in the Android manifest: files are chosen through the system
picker, which needs none. If a permission is refused for good, the app says so and offers to
open Settings.

## Security and privacy

- **Off by default on the computer.** The desktop app still listens only on `127.0.0.1`. The
  phone link opens a second port (8751) on the home network only after you turn it on in
  Settings, Phone link. Turning it off closes it at once.
- **Pairing.** "Pair a phone" makes a random 256-bit key for that phone and shows it once, inside
  the QR code. The key is stored in the phone's Keystore/Keychain and in the computer's
  `data/phone_link.json` (readable only by your user on Linux and macOS). Up to 8 phones; each can
  be unlinked from either side.
- **Encryption.** Every request and answer is sealed with XSalsa20-Poly1305 (NaCl secretbox:
  PyNaCl on the computer, tweetnacl on the phone) with a random nonce. The network carries only
  ciphertext, so plain HTTP on the home network is used: Android's cleartext setting is enabled
  for that reason only.
- **Checks on the computer.** Unknown phone or wrong key: refused. Each request id is accepted
  once (replay protection). Clocks more than 5 minutes apart: refused with a clear message.
  Only `/api/...` paths are forwarded, and never the phone-link settings, the API docs or the
  OpenAPI schema, so a phone can't change the link, pair more phones or read anything outside
  the API. Nothing else is served on the link port.
- **On the phone.** No accounts, analytics, ads, crash reporting or cloud services. Android
  backup is turned off for the app, so recordings aren't copied into a cloud backup. A voice
  sample and your text go only to your own linked computer, when you make a clip.
- **Consent.** Adding a voice on the phone requires the same confirmation as on the computer, and
  the confirmation date travels with the voice to the computer and in voice files.
- **Risk to know about.** Anyone who sees the QR code (or the copied code) can pair as that phone
  until you unlink it. Close the code once the phone is linked. If Windows asks about network
  access, allow private networks only.

## AI integrations

The phone uses exactly the same speech engines as the computer, running on the computer:
F5-TTS (English), IndicF5 (Tamil, Hindi) and the experimental Sinhala voice, plus the test tone
engine. Nothing was replaced, no cloud AI or paid API is called, and no keys or tokens exist in
the phone app. Engine downloads (and the free Hugging Face sign-in IndicF5 needs) stay on the
computer. The phone shows each engine's state as the computer reports it, including "not set up"
and "experimental", and says so when an engine has one fixed voice and doesn't clone.

## Build and install

Development (needs Node 22):

```sh
cd mobile
npm ci
npm test            # 32 tests; the end-to-end test also needs the backend's .venv
npm run typecheck
npx expo start      # then open in a development build on the phone
```

**Android APK** (needs JDK 17 and the Android SDK, both free):

```sh
cd mobile
npm ci
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease
# app/build/outputs/apk/release/app-arm64-v8a-release.apk (and armeabi-v7a, x86_64, universal)
python ../../scripts/android/verify_apks.py app/build/outputs/apk/release
```

The config plugin `mobile/plugins/withAndroidRelease.js` splits the build by processor type and
gives each split its own version code. Without a `VOICE_STUDIO_KEYSTORE` the release is signed
with the Android debug key, which is fine for installing on your own phone (allow "Install
unknown apps" for the app you open it with). For a store release, create your own upload key and
keep it out of the repository.

The same steps run in GitHub Actions (`.github/workflows/android.yml`), which is how the 0.2.0
APKs were made: this cloud environment can't reach `dl.google.com`, where the Android SDK lives.

**iOS** needs a Mac with Xcode (`npx expo run:ios`), or EAS Build with an Apple Developer account
to install on a device. Not attempted here.

## Testing

See [TESTING.md](TESTING.md#release-candidate-020-15-dec-2026-cloud) for the 0.2.0 results.

## Known limitations

- **Not yet run on a real phone.** The emulator walk-through covered pairing, clips, the queue,
  themes and sizes. Camera scanning, microphone quality, the share sheet's apps, Keystore hardware
  and battery savers need the phones.
- **The universal APK carries 32-bit x86 libraries too.** Harmless, only extra size; use the
  `arm64-v8a` APK on both of your phones.
- **Clips need the computer.** It must be on, running Voice Studio with the phone link on, and on
  the same network as the phone. The phone can't reach it over the internet; that would need a
  relay or VPN of your choosing (for example a free Tailscale account), which isn't built in.
- **The queue runs only while the app is open.** Clips aren't sent or fetched in the background.
- **One linked computer at a time.** Linking another replaces it.
- **No on-device speech.** English cloning measured 13 to 41 times slower than real time on a
  4-core ARM64 server and needs about 2.6 GB of memory, too much for these phones. The Sinhala
  voice is small and fast (about 0.05 of real time) and is the realistic first step; it isn't
  built in 0.2.0. See [MOBILE_IMPLEMENTATION.md](MOBILE_IMPLEMENTATION.md).
- **Computer-only settings.** Device preference, model unloading, MP3 bit rate, the default
  engine and speed, engine downloads and hardware details are managed on the computer.
- **Long samples.** The phone keeps the whole sample; the computer uses about the first 12
  seconds, the same as for uploads on the computer.
- **Large transfers are held in memory.** Fine for samples (up to 50 MB) and clips; not designed
  for very long audio.
- **iOS** hasn't been built. Its local-network prompt and background audio are configured but
  untested.
