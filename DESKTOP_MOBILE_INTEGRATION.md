# How the phone and the computer work together

The phone app makes clips with the speech engines on your own computer, over your home
network. This page describes the pairing flow, what moves between the two apps, and how each
step was checked. Encryption details are in [SECURITY.md](SECURITY.md).

Both apps must be version 0.2.0 or later: 0.2.0 phones send a request id with each voice and
clip so a resend never makes a second copy, and a 0.1 computer refuses that field.

## Pairing

1. On the computer: **Settings → Phone link**, tick **Allow linked phones to connect**. The
   computer starts a second listener on port 8751. If Windows asks, allow private networks only.
2. Type a name for the phone and press **Pair a phone**. A QR code appears. It holds the
   computer's addresses, the port, a new device id, a new random 32-byte key and the computer's
   name. It works once, for 10 minutes, and closes by itself when the phone has linked.
3. On the phone: **Settings → Link a computer**, scan the code (or paste it, or open a
   `voicestudio://link` link). Opening a link only fills in the code: the phone says to tap
   **Link** only if pairing was just started on your own computer.
4. The phone sends an encrypted health check. When the computer can open it, the pairing is
   confirmed and the phone shows the computer as linked.

Refusals the user can see: a wrong or old code ("refused"), a code whose 10 minutes ran out, a
phone more than 5 minutes off the computer's clock ("check the time"), a phone on another
network (public addresses are refused), and more than 8 phones.

**Unlinking**: on the computer, **Unlink** next to the phone (its key is deleted, and the phone's
next request is refused); on the phone, **Settings → Details → Unlink this computer** (deletes
the key from the phone).

## What moves between the apps

| What | Direction | How | Integrity and duplicates |
|---|---|---|---|
| A phone voice used in Studio | phone → computer | Sent once per computer with the clip that needs it, as a normal voice upload | Request id from the voice and its sample: a resend after a lost answer returns the voice the computer already has. If the transcript changes or the computer deleted it, it's sent again. |
| Clip text and settings | phone → computer | `POST /api/generations` through the link | Request id from the phone's clip id: a resend returns the same clip, so a lost answer never makes a second clip. |
| Progress and the finished audio | computer → phone | The phone asks every 3 seconds while a clip is open; the audio is downloaded once done | Each message is authenticated (Poly1305): a damaged or altered message is rejected, never saved. Audio is written to a temporary name and renamed when complete. |
| Stop | phone → computer | `POST …/cancel`; if the clip was already sent, the computer is told to stop too | A clip stopped while being sent is not saved when its audio arrives later. |
| The computer's voices and clips | computer → phone | **Settings → Details → Load voices / clips → Save to phone** | Same as above. |
| Voice files (`.vsvoice`) | either way | Export, then any way you choose (share sheet, USB, cloud drive of your choice) | Zip with `manifest.json` (name, language, transcript, consent date, created date) and the sample; size and entry checks on import. Consent is asked again on import. |

## When the computer is off or the network drops

- The phone keeps everything it needs: voices, finished clips (they play offline) and clips you
  write while the computer is away.
- Studio shows whether the computer was reachable and when it was last seen; **Make clip** is
  available whenever a computer is linked, and the clip waits as **Waiting for computer**.
- The text you are typing in Studio is saved as a draft, so closing the app doesn't lose it.
- While the app is open it tries again every few seconds while anything is waiting, and every 30
  seconds otherwise. When the computer answers, waiting clips are sent in order, each once.
- A clip the computer was making when it closed shows **Didn't work** with the reason, and
  **Make again**.
- Nothing is sent in the background while the app is closed (see
  [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)).

## Differences between the apps

| | Computer | Phone |
|---|---|---|
| Makes speech | Yes (F5-TTS English, IndicF5 Tamil and Hindi, Sinhala voice, test tone) | No: the linked computer makes it |
| Library | Voices, collections, clips | Its own voices, collections and clips (separate copies) |
| Engine downloads, device choice, model unloading, MP3 bit rate | Yes | No (shown, not changed) |
| Recording | Browser microphone | Phone microphone, with a read-aloud sentence |
| Playback | Browser | In-app player, lock-screen and notification controls |
| Sharing | Download WAV/MP3 | Android share sheet |
| Voice files | Import and export | Import and export |

The libraries are not kept in sync automatically: the phone copies what you ask it to copy,
so deleting a voice on one side never deletes it on the other.

## How this was checked

- Backend tests (`backend/tests/test_phone_link.py`): encryption both ways with shared test
  vectors, wrong key, replayed and old messages, garbled timestamps, link settings unreachable
  through the link, pairing codes expiring and being confirmed by first use, public addresses
  refused, and resends making exactly one voice and one clip.
- Phone tests against the real backend (`mobile/test/integration.test.ts`, 10 tests): clips in
  WAV and MP3, a voice deleted on the computer being resent, engine refusals, computer off,
  stop, copying voices and clips both ways, importing a voice file.
- The real app on an Android emulator against the real backend
  (`scripts/android/e2e_emulator.py`): see [TESTING.md](TESTING.md) for the run and its results.
- Not checked: two real devices on a real home Wi-Fi network (needs your phone and computer).
