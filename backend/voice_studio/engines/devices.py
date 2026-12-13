"""Pick where a model runs, without importing PyTorch unless it's installed."""

from __future__ import annotations

import importlib.util


def cuda_available() -> bool:
    if importlib.util.find_spec("torch") is None:
        return False
    try:
        import torch

        return bool(torch.cuda.is_available())
    except Exception:
        return False


def resolve_device(preference: str) -> str:
    if preference == "cpu":
        return "cpu"
    if cuda_available():
        return "cuda"
    if preference == "cuda":
        raise RuntimeError("No NVIDIA graphics card is available. Choose 'Automatic' or 'Processor only' in Settings.")
    return "cpu"


def is_out_of_memory(exc: BaseException) -> bool:
    text = f"{type(exc).__name__} {exc}".lower()
    return "outofmemory" in text.replace(" ", "") or "out of memory" in text


def free_gpu_memory() -> None:
    if importlib.util.find_spec("torch") is None:
        return
    try:
        import gc

        import torch

        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    except Exception:
        pass
