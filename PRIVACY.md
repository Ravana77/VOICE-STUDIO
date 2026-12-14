# Privacy

Voice Studio is built so that voices and clips stay on your own computer and phone. This page
lists everything the apps store and every connection they make, from the code (version 0.2.0).
How that data is protected is in [SECURITY.md](SECURITY.md).

## In short

- No account, no analytics, no telemetry, no advertising, no crash reporting.
- Voice samples are never uploaded to any internet service. Making a clip happens on your own
  computer.
- The phone talks only to the computer you paired it with, over your home network, encrypted.
- Nothing is shared unless you press Share, Export or Download yourself.

## Consent

Every new voice, on either app, needs the box **I'm allowed to use this voice** ticked: it's your
own voice, you have the speaker's permission, it's licensed for this use, or it's an original
character, and you won't use it to deceive anyone. The choice is stored with the voice and
travels with it in a `.vsvoice` file; importing a voice file asks again. Voice Studio has no
features for imitating a specific person without their knowledge (no scraping, no bulk import
from the internet, no hidden-speaker modes).

## What is stored, and where

| App | What | Where |
|---|---|---|
| Windows | Voice samples, their transcripts and details, collections | `data\voices\` and `data\app.db` in the app folder |
| Windows | Clips (WAV, and MP3 copies made for download) | `data\generations\`, `data\exports\` |
| Windows | Settings, paired phones and their keys | `data\app.db`, `data\phone_link.json` |
| Windows | Speech models | `models\` |
| Phone | Voice samples, clips | the app's private folder (`files/library`) |
| Phone | Library (names, transcripts, collections, clip text, queue) | the app's private database |
| Phone | Key for the linked computer | Android's secure key store |
| Phone | Studio draft text (so typing isn't lost if the app closes) | the app's private database |

Deleting a voice or clip deletes its files. Uninstalling the Windows app keeps `data` and
`models` (delete the folder to remove them); uninstalling the phone app removes everything it
stored. Android backup is off for the phone app, so nothing goes to Google's cloud backup.

## Every connection the apps make

| From | To | When | What is sent |
|---|---|---|---|
| Windows app | `127.0.0.1` (your own computer) | Always, while running | The web interface talks to the local server. Nothing leaves the computer. |
| Windows app | `huggingface.co` | Only when you press **Download** for a speech model (Settings or `download-model.ps1`) | A request for public model files. IndicF5 sends your own Hugging Face sign-in, which you set up. No voice data. |
| Windows setup | `pypi.org`, `download.pytorch.org`, ffmpeg via winget | Only when you run `setup.ps1` | Package downloads. No voice data. |
| Phone app | Your computer, on your home network (port 8751) | Only after you pair, when you make or copy clips and voices, or check the connection | Encrypted: the voice sample of a voice you use in Studio (once per computer), clip text and settings, and the finished audio coming back. |
| Phone app | Nothing else | Never | The phone app has no internet service of its own. |

Sharing goes through Android's share sheet only when you press **Share or save** or **Export**;
where it goes from there is the app you pick.

## Tests and this repository

Automated tests use generated tones and Windows' built-in synthetic voices, never anyone's real
recordings. The public repository contains no personal recordings, accounts or keys.
