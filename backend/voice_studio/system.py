"""Hardware and storage status, read without installing or changing anything."""

from __future__ import annotations

import platform
import shutil
import subprocess
from pathlib import Path

from .config import Config
from .util import folder_size


def gpu_status() -> dict:
    """Report the NVIDIA GPU, if any. Uses PyTorch when installed, else nvidia-smi."""
    try:
        import torch  # type: ignore  # optional until Milestone 4

        if torch.cuda.is_available():
            props = torch.cuda.get_device_properties(0)
            free, total = torch.cuda.mem_get_info(0)
            return {
                "available": True,
                "source": "torch",
                "name": props.name,
                "vram_total_mb": round(total / 2**20),
                "vram_free_mb": round(free / 2**20),
                "cuda_version": torch.version.cuda,
            }
    except Exception:
        pass

    smi = shutil.which("nvidia-smi")
    if smi:
        try:
            out = subprocess.run(
                [smi, "--query-gpu=name,memory.total,memory.free,driver_version", "--format=csv,noheader,nounits"],
                capture_output=True,
                text=True,
                timeout=5,
                check=True,
            ).stdout.strip().splitlines()[0]
            name, total, free, driver = [part.strip() for part in out.split(",")]
            return {
                "available": True,
                "source": "nvidia-smi",
                "name": name,
                "vram_total_mb": int(float(total)),
                "vram_free_mb": int(float(free)),
                "driver_version": driver,
            }
        except Exception as exc:  # pragma: no cover - depends on the machine
            return {"available": False, "source": "nvidia-smi", "error": str(exc)}
    return {"available": False, "source": None}


def tool_status() -> dict:
    return {name: shutil.which(name) is not None for name in ("ffmpeg", "ffprobe")}


def storage_status(cfg: Config) -> dict:
    disk = shutil.disk_usage(cfg.data_dir if cfg.data_dir.exists() else Path.cwd())
    return {
        "data_dir": str(cfg.data_dir),
        "voices_bytes": folder_size(cfg.voices_dir),
        "generations_bytes": folder_size(cfg.generations_dir),
        "exports_bytes": folder_size(cfg.exports_dir),
        "models_bytes": folder_size(cfg.models_dir),
        "database_bytes": cfg.db_path.stat().st_size if cfg.db_path.exists() else 0,
        "disk_free_bytes": disk.free,
        "disk_total_bytes": disk.total,
    }


def platform_status() -> dict:
    return {
        "os": f"{platform.system()} {platform.release()}",
        "python": platform.python_version(),
        "machine": platform.machine(),
    }
