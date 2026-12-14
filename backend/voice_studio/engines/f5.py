"""F5-TTS adapter (English).

Model: SWivid/F5-TTS, F5TTS_v1_Base. Code is MIT; the model weights are
CC-BY-NC-4.0 (non-commercial use only) because of their training data.
Model files live in the project's models/ folder, never in the user profile.
"""

from __future__ import annotations

import importlib.util
import os
from pathlib import Path

import numpy as np

from .base import EngineInfo, ProgressFn, SettingSpec, SpeechEngine, SynthesisRequest, SynthesisResult

MODEL_NAME = "F5TTS_v1_Base"
CKPT_REPO = "SWivid/F5-TTS"
CKPT_FILE = "F5TTS_v1_Base/model_1250000.safetensors"
VOCODER_REPO = "charactr/vocos-mel-24khz"
VOCODER_FILES = ("config.yaml", "pytorch_model.bin")
DOWNLOAD_SIZE_MB = 1400


def models_dir() -> Path:
    from ..config import load_config

    return load_config().models_dir


def hf_cache(base: Path | None = None) -> Path:
    return (base or models_dir()) / "huggingface"


def _cached(repo: str, filename: str, cache: Path) -> str | None:
    from huggingface_hub import try_to_load_from_cache

    found = try_to_load_from_cache(repo_id=repo, filename=filename, cache_dir=str(cache))
    return found if isinstance(found, str) and os.path.exists(found) else None


def downloaded(base: Path | None = None) -> bool:
    if importlib.util.find_spec("huggingface_hub") is None:
        return False
    cache = hf_cache(base)
    files = [(CKPT_REPO, CKPT_FILE)] + [(VOCODER_REPO, f) for f in VOCODER_FILES]
    return all(_cached(repo, f, cache) for repo, f in files)


def download(base: Path | None = None) -> None:
    """Fetch the model files (about 1.4 GB) into models/. Run once, with internet."""
    from huggingface_hub import hf_hub_download

    cache = hf_cache(base)
    cache.mkdir(parents=True, exist_ok=True)
    hf_hub_download(repo_id=CKPT_REPO, filename=CKPT_FILE, cache_dir=str(cache))
    for f in VOCODER_FILES:
        hf_hub_download(repo_id=VOCODER_REPO, filename=f, cache_dir=str(cache))


class _Progress:
    """F5-TTS reports progress through a tqdm-like object; translate it to 0..1."""

    def __init__(self, callback: ProgressFn | None):
        self.callback = callback

    def tqdm(self, iterable):
        items = list(iterable)
        total = max(1, len(items))
        for i, item in enumerate(items):
            yield item
            if self.callback:
                self.callback((i + 1) / total)


class F5Engine(SpeechEngine):
    def __init__(self, base_dir: Path | None = None) -> None:
        self._base = base_dir
        self._model = None
        self._device: str | None = None

    def info(self) -> EngineInfo:
        return EngineInfo(
            id="f5-en",
            name="F5-TTS (English)",
            description="Clones a voice from a 3 to 12 second sample. English only. Accents follow the sample.",
            languages=("en",),
            sample_rate=24_000,
            licence="Code MIT · model CC-BY-NC-4.0 (non-commercial)",
            commercial_use=False,
            needs_reference_text=True,
            settings=(
                SettingSpec("speed", "Speed", "number", 1.0, 0.7, 1.4, 0.05, help="Slower or faster speech."),
                SettingSpec(
                    "nfe_step", "Quality steps", "number", 32, 16, 64, 8,
                    help="More steps sound slightly cleaner but take longer. 32 is the model's default.",
                ),
                SettingSpec(
                    "seed", "Variation seed", "number", -1, -1, 2_147_483_647, 1,
                    help="-1 gives a different take each time. Any other number repeats the same take.",
                ),
            ),
        )

    def availability(self) -> tuple[bool, str]:
        for module in ("torch", "f5_tts"):
            if importlib.util.find_spec(module) is None:
                return False, "The F5-TTS software isn't installed. Run setup with the speech engine option."
        if not downloaded(self._base):
            return False, f"The F5-TTS model isn't downloaded yet (about {DOWNLOAD_SIZE_MB / 1000:.1f} GB)."
        return True, ""

    download_size_mb = DOWNLOAD_SIZE_MB

    def download(self) -> None:
        download(self._base)

    @property
    def loaded(self) -> bool:
        return self._model is not None

    @property
    def device(self) -> str | None:
        return self._device

    def load(self, device: str) -> None:
        from .audio_load import use_soundfile_loader

        use_soundfile_loader()
        if self._model is not None and self._device == device:
            return
        self.unload()
        cache = hf_cache(self._base)
        ckpt = _cached(CKPT_REPO, CKPT_FILE, cache)
        vocoder_config = _cached(VOCODER_REPO, VOCODER_FILES[0], cache)
        if ckpt is None or vocoder_config is None:
            raise RuntimeError("The F5-TTS model isn't downloaded yet.")
        from f5_tts.api import F5TTS

        # Load everything from models/ by path, so generating never touches the internet.
        self._model = F5TTS(
            model=MODEL_NAME,
            ckpt_file=ckpt,
            vocoder_local_path=str(Path(vocoder_config).parent),
            device=device,
            hf_cache_dir=str(cache),
        )
        self._device = device

    def unload(self) -> None:
        if self._model is None:
            return
        self._model = None
        self._device = None
        from .devices import free_gpu_memory

        free_gpu_memory()

    def synthesize(self, request: SynthesisRequest, progress: ProgressFn | None = None) -> SynthesisResult:
        if not request.text.strip():
            raise ValueError("Text is empty")
        if request.reference_wav is None or not Path(request.reference_wav).exists():
            raise ValueError("This voice has no recording.")
        if not request.reference_text.strip():
            raise ValueError("F5-TTS needs the words spoken in the voice sample. Add them in the Voice Library.")
        settings = self.validate_settings(request.settings)
        if self._model is None:
            raise RuntimeError("Model not loaded")
        seed = settings["seed"] if settings["seed"] >= 0 else None
        wav, sr, _ = self._model.infer(
            ref_file=str(request.reference_wav),
            ref_text=request.reference_text.strip(),
            gen_text=request.text.strip(),
            show_info=lambda *_a, **_k: None,
            progress=_Progress(progress),
            nfe_step=settings["nfe_step"],
            speed=settings["speed"],
            seed=seed,
        )
        return SynthesisResult(audio=np.asarray(wav, dtype=np.float32).reshape(-1), sample_rate=int(sr))
