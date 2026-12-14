# Third-party models and software

Voice Studio's own code belongs to its owner. It downloads and uses the following.

| Component | Used for | Licence | Note |
|---|---|---|---|
| F5-TTS code (SWivid) | English and Indic speech engine library | MIT | |
| F5-TTS v1 Base model weights | English voice cloning | **CC-BY-NC-4.0** | Non-commercial use only |
| IndicF5 model (ai4bharat) | Tamil and Hindi voice cloning | MIT | Gated download (free account) |
| Vocos mel 24 kHz (charactr) | Turns model output into audio | MIT | |
| Dilu Sinhala voice (chaturadilan/dilu-tts) | Sinhala standard voice, no cloning | MIT | Training data source not stated by its author |
| piper-tts | Runs the Sinhala voice | GPL-3.0 | Installed by setup, not bundled |
| PyTorch | Model runtime | BSD-3-Clause | |
| FastAPI, Uvicorn, NumPy | App server | MIT / BSD | |
| React, Vite, React Router | Interface | MIT | |
| ffmpeg | Reading recordings, MP3 export | LGPL/GPL | Installed separately (winget) |

Clips made with the English engine inherit the CC-BY-NC-4.0 non-commercial condition.
