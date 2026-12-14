# Voice Studio — Speech Model Comparison (Milestone 1)

Research date: 13 December 2026. Sources are the official model cards and repositories linked at the end.

**Nothing in this document has been tested on the target laptop yet.** Every figure is a
*documented claim* from the publisher unless it is marked **verified**. No model checkpoint
has been downloaded.

## 1. The constraint that decides everything: GPU memory

The target is an ASUS TUF A15 with an RTX 3050 Laptop GPU. ASUS's own spec sheet for the
TUF A15 (2022, FA507RC) lists the RTX 3050 Laptop GPU with **4 GB GDDR6**. Some later RTX 3050
laptops ship with 6 GB. The real figure must come from `scripts/check_hardware.ps1`.

Planning assumption until then: **4 GB VRAM**, of which roughly 3.3–3.5 GB is usable after
Windows and the driver take their share.

## 2. Candidates

| Model | Params | Weights licence | Cloning | English | Hindi | Tamil | Sinhala | Documented VRAM | Fits 4 GB? |
|---|---|---|---|---|---|---|---|---|---|
| **VoxCPM 2** (OpenBMB) | 2B | Apache-2.0 | Yes, short clip | Yes | Yes | No | No | ~8 GB | **No** |
| VoxCPM 1.5 | 0.8B | Apache-2.0 | Yes | Yes | No (zh/en focus) | No | No | ~6 GB | No |
| VoxCPM 1.0 | 0.5B | Apache-2.0 | Yes | Yes | No | No | No | ~5 GB | No |
| **Qwen3-TTS** Base (Alibaba) | 0.6B / 1.7B | Apache-2.0 | Yes, "3-second" clip + transcript | Yes | No | No | No | Not stated | 0.6B: maybe, unverified |
| **Maya 2 Native** (Maya Research) | ~2.5B | Apache-2.0 (Mimi codec CC-BY-4.0) | Yes, 3–10 s + transcript | Yes | Yes | Yes | No | 7.7 GB steady, 9.2 GB peak; Linux only, 12 GB GPU suggested | **No** |
| **F5-TTS v1** base (SWivid) | ~0.34B | **CC-BY-NC** (code MIT) | Yes, ref clip + transcript | Yes | No | No | No | Not stated; small model | Likely, unverified |
| **IndicF5** (AI4Bharat) | 0.4B | **MIT** | Yes, ref clip + transcript | Not listed | Yes | Yes | No | Not stated; same family as F5 | Likely, unverified |
| F5 Sinhala (community, tharindumihi) | ~0.65B est. | **CC-BY-NC** | Claimed, similarity "variable" | No | No | No | Yes (1 speaker, 7.7 h) | Not stated | Likely, unverified |
| Chatterbox Multilingual (Resemble) | 0.5B | MIT, adds inaudible watermark | Yes | Yes | Yes | No | No | Third-party guide: 6 GB min | Doubtful |
| XTTS-v2 (Coqui) | ~0.47B | **Coqui Public Model Licence (non-commercial)**; Coqui has shut down | Yes, 3 s+ | Yes | Yes | No | No | Not stated | Likely, unverified |
| Indic-Mio (SPRINGLab) | 0.6B | Apache-2.0 | Yes, speaker embedding | Yes | 22 Indian langs | Claimed | No | Not stated | Maybe; very new |
| Dilu TTS (Piper, Sinhala) | ~60 MB | MIT | **No** (one fixed voice) | No | No | No | Yes | CPU, tiny | Yes |

## 3. Language-by-language verdict

| Priority | Language | Best realistic option on 4 GB | Confidence |
|---|---|---|---|
| 1 | English | F5-TTS v1 base (non-commercial weights) | Medium: well known, untested on this GPU |
| 2 | Indian English | F5-TTS v1 cloning an Indian-English speaker; accent follows the reference clip | Low–medium: depends on the clip; untested |
| 3 | Tamil | IndicF5 (MIT) | Medium: documented, untested |
| 4 | Hindi | IndicF5 (MIT) | Medium: documented, untested |
| 5 | Sri Lankan English | Same as Indian English: clone a Sri Lankan speaker with F5-TTS English | Low: no model trained for it |
| 6 | Sinhala | No permissively licensed **cloning** model exists. Options: community F5 Sinhala checkpoint (non-commercial, single-speaker training), or fine-tuning F5/IndicF5 on Sinhala data later | **Low. Not claimed to work.** |

Plain summary: English, Tamil and Hindi cloning are realistic on this laptop. Sri Lankan
and Indian English rely on the reference clip carrying the accent. Native-quality Sinhala
cloning is **not** available off the shelf; it is a research item for a later milestone.

## 4. Decision: first engine

**Engine family: F5-TTS (flow matching), run through one adapter that can load different
F5-style checkpoints.**

1. **Milestone 4 starts with F5-TTS v1 base for English.** Smallest well-documented
   cloning model, runs on CPU as a slow fallback, MIT code, large community.
2. **Then add IndicF5** (MIT weights) for Tamil and Hindi, through the same adapter.
3. **Sinhala** is added only as an *experimental* checkpoint, clearly labelled, after
   English/Tamil/Hindi work.

Why not the others:
- **VoxCPM 2** and **Maya 2 Native** are the strongest multilingual options, but need
  8–9 GB VRAM. Maya 2 is also Linux-only. They become options if the laptop turns out
  to have more VRAM or the user upgrades. The adapter design keeps that door open.
- **Qwen3-TTS** has no Indian languages.
- **Chatterbox Multilingual** has a clean MIT licence and Hindi, but no Tamil and its
  documented VRAM floor is above 4 GB. Kept as the **second engine candidate** for a
  commercially clean English path, to be measured, not assumed.
- **XTTS-v2** is non-commercial and its publisher no longer exists to grant a licence.

### Licence warning to carry forward

F5-TTS v1 base weights and the Sinhala F5 checkpoint are **CC-BY-NC (non-commercial)**.
That is fine for personal, local use. If Voice Studio is ever sold or used commercially,
the English engine must be swapped for a permissively licensed one (Chatterbox, Qwen3-TTS,
VoxCPM). IndicF5 (MIT) is not affected.

## 5. What needs measuring in Milestone 4 (not yet verified)

- Peak VRAM of F5-TTS and IndicF5 in fp16 on the RTX 3050.
- Seconds of compute per second of audio (real-time factor) on GPU and on CPU.
- Speaker similarity with 5–15 s reference clips in each language.
- Whether Indian/Sri Lankan English accents survive cloning.

## Sources

- [VoxCPM 2 model card](https://huggingface.co/openbmb/VoxCPM2), [VoxCPM FAQ (VRAM table, Windows notes)](https://voxcpm.readthedocs.io/en/latest/faq.html)
- [Qwen3-TTS repository](https://github.com/QwenLM/Qwen3-TTS), [Qwen3-TTS 1.7B Base card](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-Base)
- [Maya 2 Native card (mirror of maya-research/maya2-native)](https://huggingface.co/riasatsk/maya2-native)
- [F5-TTS repository](https://github.com/SWivid/F5-TTS)
- [IndicF5 model card](https://huggingface.co/ai4bharat/IndicF5)
- [Sinhala F5 community checkpoint](https://hface.pages.dev/tharindumihi/tts-si-F5-TTS)
- [Chatterbox README](https://huggingface.co/ResembleAI/chatterbox/blob/main/README.md), [Clore.ai Chatterbox guide](https://docs.clore.ai/guides/audio-and-voice/chatterbox-tts)
- [XTTS documentation](https://coqui-tts.readthedocs.io/en/latest/models/xtts.html)
- [Indic-Mio card](https://huggingface.co/SPRINGLab/Indic-Mio)
- [Dilu TTS (Sinhala Piper)](https://huggingface.co/chaturadilan/dilu-tts)
- [ASUS TUF Gaming A15 (2022) spec sheet](https://asus.com/laptops/for-gaming/tuf-gaming/asus-tuf-gaming-a15-2022/techspec)

## Update, 14 Dec 2026: what was built

- **English:** F5-TTS v1 Base (`f5-en`).
- **Tamil and Hindi:** IndicF5 (`indicf5`), loaded directly with the F5-TTS library instead of the
  repository's `trust_remote_code` wrapper, so no downloaded code runs.
- **Sinhala:** Dilu (`dilu-si`), offered as an *experimental standard voice that does not clone*.
  The community F5 Sinhala checkpoint was not added: it is gated, its network layout isn't
  documented, it needs a modified F5-TTS fork, and it was trained on one speaker, so cloning
  would be weak and it couldn't be tested here.
