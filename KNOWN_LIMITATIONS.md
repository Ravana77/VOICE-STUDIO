# Known limitations (version 0.2.0)

What doesn't work yet, what hasn't been tested, and why. Test results are in
[TESTING.md](TESTING.md).

## Not yet tested on your own devices

Everything below was tested on cloud machines: GitHub's Windows Server runners (no graphics
card) and an Android emulator. None of it has run on your laptop, a Vivo Y51 or a Poco X7 Pro.
The checks that need your devices are listed in [TESTING.md](TESTING.md#checks-that-need-your-devices).

- **Graphics card speed and memory** (RTX 3050 Laptop): unmeasured. The cloud tests ran on the
  processor, which is many times slower.
- **Real microphones and speakers**: the emulator's microphone and the Windows runner have no
  real sound. Recording quality, the level meter and how clips sound through a phone speaker
  need a person.
- **Camera scanning of the QR code**: the emulator has no camera in these tests; pairing was
  tested by opening the pairing link instead.
- **A real home Wi-Fi network**: the emulator reaches the computer through its built-in
  network bridge, not through a router. Routers that isolate devices ("AP isolation", common on
  guest networks) block the phone link.
- **Lock screen and notification controls**: checked on the emulator's media session; how they
  look on Funtouch OS (Vivo) and HyperOS (Poco) isn't checked.
- **Battery optimisation**: Vivo and Xiaomi phones stop apps more aggressively than stock
  Android. Clips are only sent and fetched while the app is open, so this mainly affects
  background playback.

## Phone app

- **Clips need the computer.** It must be on, running Voice Studio with the phone link on, on
  the same network. There is no internet relay; a VPN of your choosing (for example Tailscale)
  works because its addresses count as local.
- **No speech on the phone.** See [On-device speech](#on-device-speech).
- **The queue runs only while the app is open.** Nothing is sent or fetched in the background.
- **One linked computer at a time.** Linking another replaces it.
- **Libraries aren't synced.** The phone copies voices and clips when you ask; deleting on one
  side doesn't delete on the other.
- **Portrait only** on phones. Large-screen Android 16 devices may ignore this and show the
  app in a window.
- **Debug-key signing.** The APKs are signed with Android's public debug key. Anyone could sign
  an APK with the same key, so only install APKs from this project's Releases page and check
  the checksum. A future store release would use a private key and would need a reinstall.
- **Phone and computer versions must match** (0.2.0 or later on both) because of the resend
  protection.

## iOS

Not built. Building needs macOS with Xcode 16 or later (or Expo's EAS Build service) and, to
install on an iPhone, an Apple Developer account (free for your own device for 7 days, or the
paid programme). The code has no Android-only parts apart from the release packaging plugin;
the iOS local-network permission text and background audio are configured. Steps once a Mac is
available: `cd mobile && npm ci && npx expo run:ios --device`.

## Windows app

- **Installer isn't code-signed**, so SmartScreen warns on first run.
- **Setup downloads about 3 GB of Python packages** and needs Python 3.10 to 3.13 already
  installed; the installer doesn't include Python.
- **Processor-only speed**: on GitHub's 4-core Windows runner an English clip of a few seconds
  takes minutes. A supported NVIDIA card is strongly recommended for English, Tamil and Hindi.
- **Tamil and Hindi need a Hugging Face sign-in** to download IndicF5 (its licence terms).
- **The Sinhala voice is a fixed voice**: it doesn't clone the chosen voice.

## On-device speech

See [MOBILE_IMPLEMENTATION.md](MOBILE_IMPLEMENTATION.md#on-device-speech) for the measurements
and the reasoning.
