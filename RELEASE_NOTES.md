# Voice Studio 0.2.0 release notes

**Status: release candidate, tested on cloud machines only.** Nothing in this release has run on
the owner's laptop, a Vivo Y51 or a Poco X7 Pro yet. What was tested, where, and what still
needs real devices is in [TESTING.md](TESTING.md) and [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## Downloads

| File | For | Notes |
|---|---|---|
| `VoiceStudio-0.2.0-windows-setup.exe` | Windows 10 and 11, 64-bit | Installs for your user only, no administrator rights. Not code-signed, so SmartScreen warns |
| `VoiceStudio-0.2.0-windows.zip` | Windows, portable | Unzip anywhere and run `setup.ps1` |
| `VoiceStudio-android-0.2.0-arm64-v8a-release.apk` | 64-bit Android phones, which is almost every recent phone, including the Vivo Y51 and Poco X7 Pro | Start here |
| `VoiceStudio-android-0.2.0-armeabi-v7a-release.apk` | Older 32-bit Android phones | |
| `VoiceStudio-android-0.2.0-x86_64-release.apk` | Android emulators and x86 Chromebooks | |
| `VoiceStudio-android-0.2.0-universal-release.apk` | Any of the above | Larger download |
| `SHA256SUMS` files | Checking the downloads | Compare with `Get-FileHash` (Windows) or `sha256sum` |

SHA-256 checksums (Android packages from build run 49437975947, commit 315ce62):

```
0ebb43c88eb36c5bf8f9871b438f90fd901893cd000659b4cd98fe36343bf69e  VoiceStudio-android-0.2.0-arm64-v8a-release.apk
1df9f51b37e222d8d536bc2ae8201eec67ea7b7536445e530bb8fae426a987ca  VoiceStudio-android-0.2.0-armeabi-v7a-release.apk
d8f99ebc0f1d3c3e2de3ceb6894d36431c1c392a872a137b4f653759b356e777  VoiceStudio-android-0.2.0-x86_64-release.apk
636cf520a884af1f97b3a8ed4b3c748898e991b01d3492f8de73c6830f0a32a8  VoiceStudio-android-0.2.0-universal-release.apk
7c5b32f417a15a613d2c6ddc201a05fcfe9bdbe1d8e50e5408892b2bd711fd52  VoiceStudio-0.2.0-windows.zip
a948b39ae529f16ee80c587586cf3d124c4d63533328b11fe59f4e174edb2a66  VoiceStudio-0.2.0-windows-setup.exe
```

Sizes: Windows installer 2.2 MB, portable zip 186 KB; arm64-v8a 35.6 MB, armeabi-v7a 27.7 MB, x86_64 37.1 MB, universal 92.8 MB. Signing
certificate SHA-256 `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`.

The Android packages are signed with Android's public **debug key**, not a private release key.
They install and run normally, but anyone can sign a package with the same key, so install only
from this project's Releases page and check the checksum. A future store release will use a
private key and will need an uninstall and reinstall. Android 7.0 or later is needed.

The Windows app needs Python 3.10 to 3.13 installed first (tested with 3.11); its setup downloads about 3 GB of
Python packages and, when you ask, the speech models (about 1.4 GB each). See
[INSTALLATION.md](INSTALLATION.md).

## What's new since 0.1.0

### Phone app (new)

- Its own voice library on the phone: record (with the consent confirmation), import sound files
  or `.vsvoice` voice files, collections, search, edit, export and delete.
- Studio on the phone. Clips are made by Voice Studio on your computer over your home Wi-Fi,
  end-to-end encrypted, and saved on the phone.
- Clips written while the computer is off wait and are sent the next time the app is open and
  the computer answers. Resending never makes a second copy, and text typed in Studio survives a
  restart.
- Player with lock-screen and notification controls, sharing, rename, make again and stop. A finished
  clip stops at its end.
- Linking by QR code or pairing link, with clear messages when the computer can't be reached or
  no longer accepts the phone. Check now asks the computer every time, so a phone that was
  unlinked there finds out.
- Dark and light themes.

### Windows app

- Windows installer (Inno Setup, per user) besides the portable zip, with Start menu entries for
  setup, model downloads and uninstall. Uninstalling keeps your voices, clips, settings and
  models.
- Phone link: off by default; pairing codes work once and expire after 10 minutes; the desktop
  shows when a phone has linked and closes the code; requests from outside your local network
  are refused; the link's on or off setting survives a restart.
- Tamil and Hindi (IndicF5) now use the network settings the model was trained with. Before
  this, the real model produced garbled speech (found by the Windows test).
- Interrupted uploads no longer leave temporary files behind.
- Selects in the web app have plain names for screen readers.

### Security and privacy

- No telemetry. The app's only internet use is downloading models when you ask.
- The phone app asks only for microphone, camera (QR scanning, optional), notifications (player
  controls) and local network. Biometric permissions that a library added are removed. Android
  backups are off so samples don't go to a cloud backup.
- Temporary copies made for sharing are deleted at the next start.
- Details: [SECURITY.md](SECURITY.md), [PRIVACY.md](PRIVACY.md).

## Not in this release

- Speech made on the phone itself. Voice cloning measured far too slow for phones; the Sinhala
  standard voice would be fast enough and is the planned first step. See
  [MOBILE_IMPLEMENTATION.md](MOBILE_IMPLEMENTATION.md#on-device-speech).
- iPhone builds (need a Mac).
- Reaching the computer away from home, and background sending.

## Licences

The F5-TTS English model weights are CC-BY-NC-4.0: **personal, non-commercial use only**. See
[THIRD_PARTY_LICENCES.md](THIRD_PARTY_LICENCES.md).
