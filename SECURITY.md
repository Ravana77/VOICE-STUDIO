# Security

This describes how Voice Studio protects voices, clips and the link between the phone and the
computer, written from the code in this repository (version 0.2.0). Privacy (what is stored,
what leaves the device) is in [PRIVACY.md](PRIVACY.md).

## Reporting a problem

Please open a GitHub issue that says only that you found a security problem, without the
details, and ask for a private way to send them. Don't put voice recordings in an issue.

## Desktop app (Windows)

| Area | What the code does |
|---|---|
| Web server | Listens on `127.0.0.1` only (port 8750, or the next free port, recorded in `data/server.json`). `TrustedHostMiddleware` accepts only `127.0.0.1`, `localhost` and `[::1]` host names, which blocks DNS-rebinding pages. |
| Other websites | `SameOriginMiddleware` refuses any request that changes something unless it comes from Voice Studio's own page (`Origin` and `Sec-Fetch-Site` checks), so a web page open in the same browser can't upload, delete or generate. Responses carry a strict Content-Security-Policy, `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`. |
| Uploads | Voice samples up to 50 MB, voice files (`.vsvoice`) up to 60 MB. Audio is decoded with soundfile or ffmpeg into the app's own WAV; file names from the user are never used as paths. A `.vsvoice` zip is read in memory with size and entry checks, so a crafted zip can't write outside the app folder. |
| Stored data | `data/` beside the app: `app.db` (SQLite), voice samples, clips and `phone_link.json`. Nothing is encrypted at rest beyond what Windows gives the user's account; anyone who can sign in to that Windows account can read them. |
| Speech models | Downloaded only when the user presses Download (Settings or `download-model.ps1`) from Hugging Face, into `models/`. Generation runs with `HF_HUB_OFFLINE=1` and `HF_HUB_DISABLE_TELEMETRY=1`, so making a clip never contacts the internet. IndicF5 needs the user's own free Hugging Face sign-in (token kept by `huggingface_hub` in the user's profile, never in this repository). |
| Temporary audio | Work files are written inside `data/` and removed when a job finishes; a start-up tidy-up removes leftovers from a crash and keeps real data. |
| Logs | The console log lists requests (method, path, status) and errors. It doesn't contain voice audio, keys or the text of clips. |
| Installer | Per-user Inno Setup installer, no administrator rights. Not code-signed (Windows SmartScreen will warn; see [INSTALLATION.md](INSTALLATION.md)). Uninstalling keeps `data/` and `models/`. |

## Phone link

Off until the user ticks **Allow linked phones to connect** on the computer.

- **Second listener**: when on, the computer also listens on port 8751 on all network
  interfaces, for one path only, `POST /link/v1` (and a `GET /link/hello` that reveals nothing
  but the protocol version). Everything else, including the web interface, stays on
  `127.0.0.1`.
- **Local network only**: requests from public internet addresses are refused (`403`). Private
  ranges, link-local, loopback and carrier-grade NAT/Tailscale addresses (100.64.0.0/10) are
  accepted. There is no cloud relay.
- **Pairing**: the computer makes a random 32-byte key per phone (`secrets.token_bytes`) and shows
  it once inside a QR code (`voicestudio://link?...&k=<key>`). A code that no phone has used
  within 10 minutes stops working and is removed. The first message that decrypts with the key
  confirms the pairing. Up to 8 phones; each can be unlinked on the computer, and the phone can
  unlink itself.
- **Encryption**: every request and answer is sealed with NaCl `secretbox` (XSalsa20-Poly1305)
  with a random 24-byte nonce: PyNaCl (libsodium) on the computer, `tweetnacl` on the phone.
  Test vectors in `shared/test-vectors/link-v1.json` check both sides against each other. The
  transport is plain HTTP on purpose (no certificates on a home network); a listener on the
  network sees only sizes and timing.
- **Replay and age**: each request carries a timestamp and nonce; messages more than 5 minutes
  off the computer's clock, or seen before, are refused. A garbled timestamp is refused.
- **Scope**: a phone can use the voice, clip and engine API, and nothing else. The link
  settings, `/api/docs` and `/api/openapi.json` can't be reached through the link, so a phone
  can't pair more phones or turn the link off. Requests are forwarded inside the process to
  the same API the web interface uses, with the same checks.
- **Limits**: 60 MB per request, 16 connections at a time.
- **Key storage**: the computer keeps keys in `data/phone_link.json`; the phone keeps its key
  in the Android Keystore-backed secure store (`expo-secure-store`), never in its database.

Known limits: anyone who photographs the QR code within those 10 minutes, before the phone
uses it, could pair instead (the computer would then show a phone you don't recognise; unlink
it). Someone on the same Wi-Fi can see that the phone and computer talk, but not what they say.

## Phone app (Android)

| Area | What the code does |
|---|---|
| Permissions | Microphone (recording a voice), camera (scanning the pairing code), internet and network state. Storage, overlay and other permissions are blocked in the manifest. `scripts/android/verify_apks.py` fails the build if a package asks for anything outside this list. |
| Storage | Voice samples and clips in the app's private folder (`files/library`); the library in a private SQLite database. Android doesn't let other apps read them. |
| Backup | `android:allowBackup="false"`: recordings and keys aren't copied to Google's cloud backup or to a computer by `adb backup`. |
| Temporary copies | Copies made for the share sheet, picked files and unsaved recordings live in the app's cache and are deleted each time the app opens. |
| Network | Cleartext HTTP is allowed only because the link payload is encrypted (see above). The app contacts only the computer addresses in its pairing code. |
| Pairing links | A `voicestudio://link` link opened from another app only fills in the code; the user still has to tap **Link**, and the app tells them to do so only if they just started pairing. |
| Release signing | See [INSTALLATION.md](INSTALLATION.md). The packages in the 0.2.0 release are signed with the publicly known Android debug key, because no private release key is kept in this public repository. Android treats an update signed with a different key as a different app. |
| Logs | The app writes nothing about voices, keys or clip text to the Android log. |

## What's never in this repository

No signing keys, API tokens, passwords, personal recordings or user data. Tests use generated
tones and, on the Windows test machine, Windows' built-in synthetic voices.
