# Installing Voice Studio on Windows

Voice Studio runs on your own computer. After the one-time setup and model download,
it works without the internet, and nothing you record or generate leaves the computer.

## What you need

- Windows 10 or 11, 64-bit
- About 20 GB of free disk space
- An NVIDIA graphics card is recommended (tested design target: RTX 3050 Laptop, 4 GB).
  Without one, speech is made on the processor, which is much slower.
- Python 3.11: `winget install Python.Python.3.11` (or python.org; tick "Add to PATH")
- ffmpeg: `winget install Gyan.FFmpeg` (setup offers to do this for you)
- Node.js is only needed if your copy doesn't include the prebuilt interface
  (the release download does).

## Steps

1. Unzip Voice Studio into a folder you'll keep, for example `C:\VoiceStudio`.
2. Open PowerShell in that folder (in File Explorer: File > Open Windows PowerShell,
   or right-click while holding Shift).
3. Install the app and its speech engines (about 3 GB of packages, 5 to 15 minutes):
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\setup.ps1 -SpeechEngine
   ```
4. Download the speech models you want (once each):
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\download-model.ps1            # English, about 1.4 GB
   powershell -ExecutionPolicy Bypass -File .\download-model.ps1 dilu-si    # Sinhala standard voice, about 65 MB
   powershell -ExecutionPolicy Bypass -File .\download-model.ps1 indicf5    # Tamil and Hindi, about 1.5 GB
   ```
   You can also download them later from **Settings** inside the app.
   Tamil and Hindi need a free Hugging Face account: sign in at huggingface.co, open the
   `ai4bharat/IndicF5` model page, accept its conditions, and create a read token under
   Settings > Access Tokens. Voice Studio asks for the token during the download and doesn't save it.
5. Start Voice Studio by double-clicking **Voice Studio.cmd**, or run `.\start.ps1`.
   It opens `http://127.0.0.1:8750` in your browser. Close the black window to stop it.

## First clip

1. **Add Voice:** record or upload 5 to 12 seconds of clear speech from a voice you're allowed
   to use, type the exact words spoken, and tick the consent box.
2. **Studio:** pick the voice and language, type your text and press Generate.
3. **History:** play, rename, download (WAV or MP3) or delete your clips.

## Using the phone app

1. In Voice Studio on the computer, open **Settings > Phone link** and turn it on. If Windows asks
   whether to allow network access, allow **private networks** only.
2. Press **Pair a phone**, type the phone's name, and keep the QR code on screen.
3. In the phone app, open **Home > Link a computer** and scan the code (or paste the copied code).
4. Close the code on the computer once the phone says it's linked. Anyone who sees it can pair
   until you unlink that phone.

The phone and computer must be on the same Wi-Fi. Turn the phone link off when you don't need it.
Building and installing the phone app is described in [MOBILE.md](MOBILE.md).

## If something goes wrong

| Problem | What to do |
|---|---|
| "Python 3.10 to 3.13 was not found" | Install Python 3.11, open a new PowerShell window, run setup again |
| "ffmpeg was not found" | `winget install Gyan.FFmpeg`, then open a new PowerShell window |
| PyTorch install fails with CUDA | Update the NVIDIA driver, or run setup with `-Cuda cu128`, or `-CpuOnly` |
| A clip says it was made on the processor | The graphics card ran out of memory; shorter text helps. Settings > Free memory |
| The browser page doesn't open | Open the address shown in the black window (usually `http://127.0.0.1:8750`) while it is open |
| "Port 8750 isn't available" | Nothing to do: Voice Studio picks the next free port and opens it |
| The phone says it can't reach the computer | Check both are on the same Wi-Fi, Voice Studio is open, the phone link is on, and Windows Firewall allows it on private networks |
| The phone says the clocks don't match | Set both the phone and the computer to set their time automatically |
| Hardware details for support | `powershell -ExecutionPolicy Bypass -File .\scripts\check_hardware.ps1` |

Everything Voice Studio installs stays inside its folder (`.venv`, `models`, `data`).
To remove it completely, delete the folder (and ffmpeg via `winget uninstall Gyan.FFmpeg`
if you installed it only for this).
