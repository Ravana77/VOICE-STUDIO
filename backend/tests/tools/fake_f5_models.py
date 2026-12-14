"""Build a stand-in F5-TTS model cache with RANDOM weights (development only).

The real model can't be downloaded on machines without Hugging Face access.
This creates files with the same names, layout and network size as the real
ones, so the full pipeline (worker, adapter, F5-TTS library, vocoder, WAV
writing) can be exercised and timed. The output is noise, not speech.

Usage: python tests/tools/fake_f5_models.py <models_dir>
"""

from __future__ import annotations

import sys
from pathlib import Path

VOCOS_CONFIG = """\
feature_extractor:
  class_path: vocos.feature_extractors.MelSpectrogramFeatures
  init_args:
    sample_rate: 24000
    n_fft: 1024
    hop_length: 256
    n_mels: 100
    padding: center
backbone:
  class_path: vocos.models.VocosBackbone
  init_args:
    input_channels: 100
    dim: 512
    intermediate_dim: 1536
    num_layers: 8
head:
  class_path: vocos.heads.ISTFTHead
  init_args:
    dim: 512
    n_fft: 1024
    hop_length: 256
    padding: center
"""


def _snapshot(cache: Path, repo: str) -> Path:
    root = cache / f"models--{repo.replace('/', '--')}"
    rev = "0" * 40
    (root / "refs").mkdir(parents=True, exist_ok=True)
    (root / "refs" / "main").write_text(rev)
    snap = root / "snapshots" / rev
    snap.mkdir(parents=True, exist_ok=True)
    return snap


def build(models_dir: Path) -> None:
    import torch
    from importlib.resources import files

    from f5_tts.infer.utils_infer import get_tokenizer
    from f5_tts.model import CFM, DiT
    from omegaconf import OmegaConf
    from safetensors.torch import save_file
    from vocos import Vocos

    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
    from voice_studio.engines import f5

    cache = f5.hf_cache(models_dir)
    cfg = OmegaConf.load(str(files("f5_tts").joinpath("configs/F5TTS_v1_Base.yaml")))
    _, vocab_size = get_tokenizer(str(files("f5_tts").joinpath("infer/examples/vocab.txt")), "custom")
    mel = cfg.model.mel_spec
    model = CFM(
        transformer=DiT(**cfg.model.arch, text_num_embeds=vocab_size, mel_dim=mel.n_mel_channels),
        mel_spec_kwargs=dict(n_fft=mel.n_fft, hop_length=mel.hop_length, win_length=mel.win_length,
                             n_mel_channels=mel.n_mel_channels, target_sample_rate=mel.target_sample_rate,
                             mel_spec_type=mel.mel_spec_type),
        vocab_char_map=None,
    )
    state = {k: v.contiguous() for k, v in model.state_dict().items()}
    snap = _snapshot(cache, f5.CKPT_REPO)
    ckpt = snap / f5.CKPT_FILE
    ckpt.parent.mkdir(parents=True, exist_ok=True)
    save_file(state, str(ckpt))
    print(f"fake checkpoint: {ckpt} ({ckpt.stat().st_size / 2**20:.0f} MB, {sum(v.numel() for v in state.values()) / 1e6:.0f}M params)")

    vsnap = _snapshot(cache, f5.VOCODER_REPO)
    (vsnap / "config.yaml").write_text(VOCOS_CONFIG)
    vocoder = Vocos.from_hparams(str(vsnap / "config.yaml"))
    torch.save(vocoder.state_dict(), vsnap / "pytorch_model.bin")
    print("fake vocoder written")


def build_indic(models_dir: Path) -> None:
    """Stand-in for ai4bharat/IndicF5: Base layout, Indian-script vocabulary, wrapper prefixes."""
    from f5_tts.model import CFM, DiT
    from f5_tts.model.utils import get_tokenizer
    from safetensors.torch import save_file

    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
    from voice_studio.engines import indicf5

    snap = _snapshot(indicf5.hf_cache(models_dir), indicf5.REPO)
    vocab = snap / indicf5.VOCAB_FILE
    vocab.parent.mkdir(parents=True, exist_ok=True)
    chars = [" "] + [chr(c) for c in range(33, 127)] + [chr(c) for c in range(0x0900, 0x0980)] + [chr(c) for c in range(0x0B80, 0x0C00)]
    vocab.write_text("\n".join(chars) + "\n", encoding="utf-8")
    _, vocab_size = get_tokenizer(str(vocab), "custom")
    model = CFM(transformer=DiT(**indicf5.ARCH, text_num_embeds=vocab_size, mel_dim=100),
                mel_spec_kwargs=dict(n_fft=1024, hop_length=256, win_length=1024, n_mel_channels=100,
                                     target_sample_rate=24000, mel_spec_type="vocos"))
    state = {f"ema_model._orig_mod.{k}": v.contiguous() for k, v in model.state_dict().items()}
    import torch
    state["vocoder.backbone.embed.weight"] = torch.zeros(1)  # saved copies may carry the vocoder too
    save_file(state, str(snap / indicf5.MODEL_FILE))
    print(f"fake IndicF5: {(snap / indicf5.MODEL_FILE).stat().st_size / 2**20:.0f} MB, vocab {vocab_size}")


if __name__ == "__main__":
    build(Path(sys.argv[1]))
    build_indic(Path(sys.argv[1]))
