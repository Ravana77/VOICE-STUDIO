"""IndicF5 adapter (Tamil and Hindi).

Model: ai4bharat/IndicF5, MIT licence. It is the F5-TTS "Base" network trained
on Indian languages with its own character vocabulary. The files on Hugging Face
are gated: downloading needs a free Hugging Face account that has accepted the
model's conditions, and a read token. The token is used for the download only
and is never saved by Voice Studio.

The model is built and loaded here directly with the F5-TTS library, instead of
through the repository's own code (trust_remote_code), so no downloaded code runs.
"""

from __future__ import annotations

import importlib.util
import os
from pathlib import Path

import numpy as np

from .base import EngineInfo, ProgressFn, SettingSpec, SpeechEngine, SynthesisRequest, SynthesisResult
from .f5 import VOCODER_FILES, VOCODER_REPO, _cached, _Progress, hf_cache

REPO = "ai4bharat/IndicF5"
MODEL_FILE = "model.safetensors"
VOCAB_FILE = "checkpoints/vocab.txt"
DOWNLOAD_SIZE_MB = 1450
# IndicF5 was trained with the first F5-TTS code ("F5TTS_Base"). F5-TTS 1.x changed two defaults
# of the network: text padding is now masked and the position encoding goes to every attention
# head. The weights still load with the new defaults but the speech comes out garbled, so the old
# behaviour is set here, as in F5-TTS's own F5TTS_Base.yaml.
ARCH = dict(dim=1024, depth=22, heads=16, ff_mult=2, text_dim=512, conv_layers=4,
            text_mask_padding=False, pe_attn_head=1)

ACCOUNT_HELP = (
    "IndicF5's files need a free Hugging Face account. Sign in at huggingface.co, open the "
    "ai4bharat/IndicF5 model page and accept its conditions, then create a read token under "
    "Settings > Access Tokens and paste it here. Voice Studio uses it for this download only."
)


def _files() -> list[tuple[str, str]]:
    return [(REPO, MODEL_FILE), (REPO, VOCAB_FILE)] + [(VOCODER_REPO, f) for f in VOCODER_FILES]


def downloaded(base: Path | None = None) -> bool:
    if importlib.util.find_spec("huggingface_hub") is None:
        return False
    cache = hf_cache(base)
    return all(_cached(repo, f, cache) for repo, f in _files())


class AccountNeeded(RuntimeError):
    pass


def download(base: Path | None = None, token: str | None = None) -> None:
    from huggingface_hub import hf_hub_download
    from huggingface_hub.errors import GatedRepoError, RepositoryNotFoundError

    cache = hf_cache(base)
    cache.mkdir(parents=True, exist_ok=True)
    try:
        for repo, filename in _files():
            hf_hub_download(repo_id=repo, filename=filename, cache_dir=str(cache),
                            token=(token or None) if repo == REPO else None)
    except (GatedRepoError, RepositoryNotFoundError) as exc:
        raise AccountNeeded(ACCOUNT_HELP) from exc


def clean_state_dict(state: dict) -> dict:
    """Map the saved weights onto F5-TTS's model.

    Saved copies of IndicF5 can carry wrapper prefixes ("ema_model.", torch.compile's
    "_orig_mod.") and the vocoder's own weights ("vocoder."), which are loaded separately.
    """
    out = {}
    for key, value in state.items():
        if key in ("initted", "step") or key.startswith(("vocoder.", "ema_model.vocoder.")):
            continue
        for prefix in ("ema_model.", "_orig_mod.", "model."):
            while key.startswith(prefix):
                key = key[len(prefix):]
        key = key.replace("._orig_mod.", ".")
        if key in ("mel_spec.mel_stft.mel_scale.fb", "mel_spec.mel_stft.spectrogram.window"):
            continue
        out[key] = value
    return out


class IndicF5Engine(SpeechEngine):
    download_size_mb = DOWNLOAD_SIZE_MB
    needs_account = True
    account_help = ACCOUNT_HELP

    def __init__(self, base_dir: Path | None = None) -> None:
        self._base = base_dir
        self._model = None
        self._vocoder = None
        self._device: str | None = None

    def info(self) -> EngineInfo:
        return EngineInfo(
            id="indicf5",
            name="IndicF5 (Tamil and Hindi)",
            description=(
                "Clones a voice from a 3 to 12 second sample and speaks Tamil or Hindi. "
                "Works best with a sample in the same language, with its exact words typed in."
            ),
            languages=("ta", "hi"),
            sample_rate=24_000,
            licence="Code and model MIT",
            commercial_use=True,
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
            return False, f"The IndicF5 model isn't downloaded yet (about {DOWNLOAD_SIZE_MB / 1000:.1f} GB, needs a free Hugging Face account)."
        return True, ""

    def download(self, token: str | None = None) -> None:
        download(self._base, token)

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
        paths = {name: _cached(repo, name, cache) for repo, name in _files()}
        if not all(paths.values()):
            raise RuntimeError("The IndicF5 model isn't downloaded yet.")
        os.environ["HF_HUB_OFFLINE"] = "1"

        import torch
        from f5_tts.infer.utils_infer import hop_length, load_vocoder, n_fft, n_mel_channels, target_sample_rate, win_length
        from f5_tts.model import CFM, DiT
        from f5_tts.model.utils import get_tokenizer
        from safetensors.torch import load_file

        vocab_map, vocab_size = get_tokenizer(paths[VOCAB_FILE], "custom")
        model = CFM(
            transformer=DiT(**ARCH, text_num_embeds=vocab_size, mel_dim=n_mel_channels),
            mel_spec_kwargs=dict(n_fft=n_fft, hop_length=hop_length, win_length=win_length,
                                 n_mel_channels=n_mel_channels, target_sample_rate=target_sample_rate,
                                 mel_spec_type="vocos"),
            odeint_kwargs=dict(method="euler"),
            vocab_char_map=vocab_map,
        )
        state = clean_state_dict(load_file(paths[MODEL_FILE], device="cpu"))
        missing, unexpected = model.load_state_dict(state, strict=False)
        missing = [k for k in missing if not k.startswith("mel_spec.")]
        if missing or unexpected:
            raise RuntimeError(
                f"The IndicF5 model file doesn't match the expected layout ({len(missing)} missing, "
                f"{len(unexpected)} unexpected weights, for example {(missing or unexpected)[0]})."
            )
        half = device == "cuda" and torch.cuda.get_device_properties(0).major >= 7
        self._model = model.to(torch.float16 if half else torch.float32).to(device).eval()
        self._vocoder = load_vocoder("vocos", is_local=True, local_path=str(Path(paths["config.yaml"]).parent), device=device)
        self._device = device

    def unload(self) -> None:
        if self._model is None:
            return
        self._model = None
        self._vocoder = None
        self._device = None
        from .devices import free_gpu_memory

        free_gpu_memory()

    def synthesize(self, request: SynthesisRequest, progress: ProgressFn | None = None) -> SynthesisResult:
        if not request.text.strip():
            raise ValueError("Text is empty")
        if request.reference_wav is None or not Path(request.reference_wav).exists():
            raise ValueError("This voice has no recording.")
        if not request.reference_text.strip():
            raise ValueError("IndicF5 needs the words spoken in the voice sample. Add them in the Voice Library.")
        settings = self.validate_settings(request.settings)
        if self._model is None:
            raise RuntimeError("Model not loaded")

        from f5_tts.infer.utils_infer import infer_process, preprocess_ref_audio_text
        from f5_tts.model.utils import seed_everything

        seed = settings["seed"] if settings["seed"] >= 0 else int(np.random.randint(0, 2**31 - 1))
        seed_everything(seed)
        quiet = lambda *_a, **_k: None  # noqa: E731
        ref_file, ref_text = preprocess_ref_audio_text(str(request.reference_wav), request.reference_text.strip(), show_info=quiet)
        wav, sr, _ = infer_process(
            ref_file, ref_text, request.text.strip(), self._model, self._vocoder,
            mel_spec_type="vocos", show_info=quiet, progress=_Progress(progress),
            nfe_step=settings["nfe_step"], speed=settings["speed"], device=self._device,
        )
        return SynthesisResult(audio=np.asarray(wav, dtype=np.float32).reshape(-1), sample_rate=int(sr))
