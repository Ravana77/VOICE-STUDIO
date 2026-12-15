# Changelog

## 0.2.0 (unreleased draft, December 2026)

First release with installable packages: the Android phone app and a Windows installer.

### Phone app (Android)

- Installable APKs for 64-bit ARM phones (arm64-v8a), 32-bit ARM phones (armeabi-v7a), x86_64
  (emulators, Chromebooks) and one universal APK, built on GitHub's Linux runner, each with
  its own version code so Android picks the right one.
- A message sent again after a lost answer never makes a second clip or a second voice on the
  computer (request ids, matched by the desktop).
- Stopping a clip while it's being sent now stops it on the computer too, and its late audio is
  not saved.
- Editing a voice's transcript sends the updated voice to the computer next time.
- Studio keeps the text you're typing if the app closes, and says which computer it's using and
  when it was last reached.
- A finished clip stops at its end instead of starting again (on Android the player kept
  looping after its end).
- Check now asks the computer every time, so a phone the computer has unlinked finds out.
- Pairing links (`voicestudio://link`) open the app with the code filled in; you still tap Link.
- Temporary copies (share copies, picked files, unsaved recordings) are deleted when the app
  opens.
- No biometric permissions; camera and microphone are optional features, so devices without
  them can install; notification permission for the lock-screen playback controls; ready for
  Android 17's local-network permission.
- ESLint added; lint, type check and 32 tests run on every Android build, followed by a
  walk-through of the installed app on an Android emulator against a real backend.

### Windows app

- Per-user installer (`VoiceStudio-0.2.0-windows-setup.exe`) with Start menu shortcuts, beside
  the portable zip. Uninstalling keeps your voices, clips, settings and models.
- Phone link: a pairing code works for 10 minutes and once; the first message from the phone
  confirms it; requests from outside the local network are refused; a garbled timestamp is
  refused; the QR code closes by itself when the phone links.
- Database version 3: request ids on voices and clips.
- Start-up tidy-up also removes uploads cut off by a crash.
- Tamil and Hindi: IndicF5 now runs with the network settings it was trained with. With F5-TTS
  1.x's newer defaults it produced garbled speech (transcripts 1.4 to 4.5 times longer than the
  text); now a Tamil clip transcribes back with 6 % character errors and keeps the speaker.
- Screen readers hear each drop-down's own name ("Voice") rather than its name plus the chosen
  option.
- Setup accepts Python 3.10 to 3.13 (the tests ran on 3.11).

### Builds

- GitHub Actions builds, verifies and walks through the Android APKs, and builds, installs and
  tests the Windows packages on a clean Windows computer. Both try to attach the packages to a
  draft release; when GitHub refuses that permission, the packages stay in the run's artifacts
  and the build still passes.

### Documentation

SECURITY, PRIVACY, KNOWN_LIMITATIONS, MOBILE_IMPLEMENTATION, DESKTOP_MOBILE_INTEGRATION,
RELEASE_NOTES and this changelog; README, INSTALLATION and TESTING updated.

## 0.1.0 (13 to 14 December 2026, not released as packages)

- Windows app: voice library with consent, recording and upload, Studio with F5-TTS English
  cloning, IndicF5 Tamil and Hindi, an experimental Sinhala voice, background generation with
  progress and cancel, history, WAV and MP3 downloads, cross-site protection, setup scripts.
- Phone app source: library, clip queue, encrypted phone link, voice files.
- Real English cloning checked end to end on a clean Windows test machine.
