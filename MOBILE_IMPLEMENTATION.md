# Phone app: how it's built (version 0.2.0)

This page is for anyone working on the phone app (`mobile/`). What the app does for its user is
in [MOBILE.md](MOBILE.md); how it talks to the computer is in
[DESKTOP_MOBILE_INTEGRATION.md](DESKTOP_MOBILE_INTEGRATION.md).

## Stack

- **Expo SDK 58, React Native 0.88**, TypeScript, React Navigation (bottom tabs Home, Voices,
  Studio, Clips, Settings, plus stack screens).
- **Storage**: `expo-sqlite` for the library (voices, collections, clips, queued requests, the
  linked computer, preferences); `expo-file-system` for audio in the app's private documents
  folder. Android backups are turned off (`allowBackup: false`), so voice samples don't go to a
  cloud backup.
- **Secrets**: the link key is kept in `expo-secure-store` (Android Keystore-backed). Biometric
  unlock isn't used, so the biometric permissions that library adds are removed.
- **Audio**: `expo-audio` for recording, playback and the media session (notification and lock
  screen controls, background playback).
- **Encryption**: `tweetnacl` (NaCl secretbox, XSalsa20-Poly1305), the same envelope as the
  desktop's PyNaCl. A shared test vector (`shared/test-vectors/`) is checked by both sides.
- **Shared code**: `shared/src` (languages, limits, the `.vsvoice` package format) is used by the
  web app and the phone app, so limits and file formats can't drift apart.

## The clip queue

`mobile/src/link/queue.ts`. Every Studio request is written to the database before anything is
sent, with a random request id. States: waiting for computer, sending, making, done, failed,
stopped.

- **Ticks** every 3 seconds while there is open work and every 30 seconds otherwise, only while
  the app is open. There is no background job, so a phone that is closed sends nothing.
- **No duplicate clips.** The request id goes to the computer, which keeps a unique index on it
  (database version 3). Sending the same request again after a lost reply returns the first
  clip instead of making a second one. The same applies to voices sent to the computer.
- **Stop** works in every state. A stop that races with the computer finishing keeps the stop.
- **Offline**: the Studio screen names the computer and says when it was last reached; the clip
  waits as "Waiting for computer" and goes the next time the app is open and the computer
  answers. Text typed in Studio is kept as a draft across app restarts.
- **Failures** are shown on the clip with the computer's own message and a "Make again" action.

## Pairing and the link

The phone scans the QR code (or opens the `voicestudio://link?...` pairing link) from the
computer's "Link a phone" screen. The code carries the computer's address, port and a one-time
key. The first encrypted request confirms the pairing; until then the computer shows "Waiting for
the phone to use its code" and the code expires after 10 minutes. The computer refuses requests
from outside the local network, from unknown devices, with clocks more than 5 minutes apart, or
larger than 60 MB. Unlinking on either side stops the link; the phone then shows "Your computer
didn't accept this phone. Link it again from the computer's Phone link screen."

## Limits on modest phones

The phone does no speech work, so the heaviest things it does are recording (at most
30 seconds; the computer uses the first 12), encrypting a voice sample or voice file (at most
50 MB and 60 MB) and playing clips. Each request is held in memory once while it is encrypted,
so a 60 MB voice file briefly needs a few hundred MB, which a phone with 4 GB handles. There is no
device-specific tuning; none was needed for the work the phone does. Temporary copies made for
the share sheet are deleted at the next start.

## On-device speech

Measured on 14 December 2026 on GitHub's free ARM64 Linux runner (4 Neoverse-N2 cores, the same
processor family as current Android phones but a server part, so faster than a phone). Script:
`scripts/ondevice/bench_engines.py`, workflow `ondevice-bench.yml`, using the desktop app's own
engine classes. RTF is seconds of work per second of audio; below 1 is faster than real time.

| Engine | Threads | Short (2.4 to 6.8 s audio) | Long (9.0 to 18.5 s audio) | Memory |
| --- | --- | --- | --- | --- |
| Sinhala "Dilu" (Piper, 61 MB) | 4 | 0.1 s, RTF 0.05 | 0.4 s, RTF 0.04 | about 470 MB process, about 100 MB for the model |
| Sinhala "Dilu" | 2 | 0.2 s, RTF 0.08 | 0.7 s, RTF 0.07 | same |
| English F5-TTS cloning (1.4 GB), 32 steps | 4 | 223 s, RTF 33 | 506 s, RTF 27 | about 2.7 GB |
| English F5-TTS cloning, 16 steps | 4 | 110 s, RTF 16 | 251 s, RTF 14 | about 2.5 GB |
| English F5-TTS cloning, 32 steps | 2 | 281 s, RTF 42 | 711 s, RTF 38 | about 2.7 GB |
| English F5-TTS cloning, 16 steps | 2 | 141 s, RTF 21 | 357 s, RTF 19 | about 2.7 GB |

What this means for your phones (estimates, not measurements on them):

- **Voice cloning (F5-TTS English, IndicF5 Tamil and Hindi) on a phone isn't realistic.** On a
  4-core server processor a 7-second sentence took about 2 to 4 minutes and needed 2.5 GB or more
  of memory just for the engine. A phone's cores are slower and are slowed further by heat, so a
  sentence would take many minutes, the app would likely be stopped for memory on a 4 GB phone
  such as the Vivo Y51, and it would drain the battery. The 1.4 GB model would also have to be
  downloaded and stored. Running it would need PyTorch on Android or a model conversion to ONNX
  that doesn't exist for F5-TTS today. Not built.
- **The Sinhala standard voice on the phone is realistic.** It made speech 12 to 25 times faster
  than real time on the server processor with about 100 MB of memory for the model. Even several
  times slower on a phone, it would still be faster than real time on both the Vivo Y51 and the
  Poco X7 Pro. It isn't voice cloning: it speaks in one fixed voice.
  - **Not built in 0.2.0**, because it can't be tested on a real phone from here and it needs
    native code: an ONNX runtime plus espeak-ng for Sinhala pronunciation (for example through
    sherpa-onnx). espeak-ng is GPL-3.0, so shipping it inside the phone app changes the app's
    licence terms; the desktop app already depends on it through piper-tts.
  - **Practical path**: add sherpa-onnx's Android library, copy the 61 MB model from the computer
    over the phone link when the user asks (no automatic download), and offer "Make on this
    phone" for Sinhala only, with the computer workflow unchanged. Measure on the Vivo Y51 before
    turning it on.
- **Until then** every clip is made by the computer, which keeps the full quality and all
  languages, and the phone keeps working offline for everything except making new clips.

The raw results are in the artifact of run 49412632002 (`bench-arm64.json`), and the earlier
x86 numbers are in [TESTING.md](TESTING.md).

## iOS

The same code is meant to run on iOS, and the local-network permission text and background audio
are configured in `app.json`. It hasn't been built: building needs macOS with Xcode, which isn't
available here. See [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md#ios).

## Building

See [INSTALLATION.md](INSTALLATION.md) for installing, and `.github/workflows/android.yml` for
the exact build. In short: `cd mobile && npm ci && npx expo prebuild --platform android && cd
android && ./gradlew assembleRelease assembleDebug`, then `python scripts/android/verify_apks.py`
on the output folder. The release packages are signed with the debug key unless the
`VOICE_STUDIO_KEYSTORE` variables are set; no signing key is in the repository.
