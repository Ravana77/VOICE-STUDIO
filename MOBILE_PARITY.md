# Desktop and phone feature parity

Every function of the desktop app (as of 14 Dec 2026), what the phone does instead, whether the
code is shared, whether it needs native phone features, and what's different. "Shared" means the
same TypeScript in `shared/src` or the same file format.

| Desktop function | Phone equivalent | Shared directly? | Needs native? | Limitations |
|---|---|---|---|---|
| **Dashboard**: version and health | Home: library counts, computer status card | Types | No | — |
| Dashboard: voice, collection and clip counts | Home stats (phone library) | No | No | Counts the phone's library; the computer's is on Your computer |
| Dashboard: engine readiness card | Studio engine notes; Your computer, Engines | Types | No | Read-only on the phone |
| **Library**: list voices | Voices tab | Types, languages | No | — |
| Search, language and collection filters | Voices tab search and filter chips | Languages | No | — |
| Play a voice sample | Play button on each voice | — | Yes (expo-audio) | — |
| Edit voice details | Edit voice | Text limits | No | — |
| Replace the sample | Voice, New sample | Limits | Yes (document picker) | Choosing a file only; re-record by adding a new voice |
| Delete voice, optionally its clips | Voice, Delete (both choices) | — | No | Copies on the computer are untouched |
| Collections: create, rename, delete, assign | Collections screen; chips in the voice form | — | No | — |
| Use in Studio | Voice, Use in Studio | — | No | — |
| Export voice file (new) | Voice, Export (share sheet) | `.vsvoice` format | Yes (sharing) | — |
| Import voice file (new) | Add a voice, Voice file | `.vsvoice` format | Yes (document picker) | — |
| **Add voice**: record in the browser with read-aloud text | Add a voice, Record | Read-aloud sentences, limits | Yes (microphone) | Untested on a device |
| Upload a sound file (WAV, MP3, M4A, FLAC, OGG, WebM) | Add a voice, Sound file | Limits | Yes (document picker) | — |
| Consent confirmation | Same checkbox, required | Wording | No | — |
| Trim long samples to about 12 s | Done by the computer when the voice is sent | — | No | The phone keeps the full sample |
| **Studio**: voice, language, engine, text up to 5,000 characters | Studio tab | Limits, languages, types | No | Needs a linked computer |
| Engine settings (speed, quality steps, seed…) | Steppers, choice chips and a seed field built from the engine's own setting list | Types | No | — |
| Generate in the background with progress | Queue: waiting, sending, making, progress bar | Types | Network | Only while the app is open; waits while the computer is off |
| Cancel | Stop | — | Network | A clip already on an unreachable computer may still finish there |
| **History**: list, filter by status | Clips tab with filter chips | Types | No | Phone clips; the computer's are on Your computer |
| Play | Play button, player bar, lock-screen controls | — | Yes (expo-audio) | Untested on a device |
| Rename | Clips, Rename | — | No | — |
| Regenerate | Make again | — | Network | — |
| Download WAV or MP3 | Format chosen when making; Share or save | — | Yes (sharing) | Change format by making again |
| Delete, delete all | Delete; Settings, Delete all finished clips | — | No | — |
| **Settings**: default language and format | Settings, New clips | Languages | No | — |
| Default engine and speed | Studio picks the first ready engine; engine defaults | — | No | Not configurable on the phone |
| Device preference, model unloading, MP3 bit rate | — | — | — | Computer only |
| Hardware and storage report | Settings, Storage on this phone; engine device on Your computer | Format helpers | Yes (free space) | No GPU details on the phone |
| Engine downloads (with Hugging Face token) | — | — | — | Computer only, by design |
| Phone link pairing (new) | Link a computer (QR scan or paste) | Pairing code format | Yes (camera, secure store) | One computer at a time |
| Dark theme | Dark and light themes, following the phone | Colours | No | — |
