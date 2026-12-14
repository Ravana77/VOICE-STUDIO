"""Shared helpers for the QA scripts that drive a running Voice Studio on the Windows test machine."""

from __future__ import annotations

import base64
import json
import os
import time
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[2]


def app_url(wait: float = 60) -> str:
    """The address of the running app, from the port it recorded in data/server.json."""
    marker = Path(os.environ.get("VOICE_STUDIO_DATA_DIR", ROOT / "data")) / "server.json"
    end = time.time() + wait
    while not marker.exists() and time.time() < end:
        time.sleep(1)
    port = json.loads(marker.read_text())["port"] if marker.exists() else 8750
    return f"http://127.0.0.1:{port}"


def wait_ready(client: httpx.Client, timeout: float = 300) -> None:
    end = time.time() + timeout
    while time.time() < end:
        try:
            if client.get("/api/health").json().get("status") == "ok":
                return
        except (httpx.HTTPError, ValueError):
            pass
        time.sleep(1)
    raise SystemExit("Voice Studio didn't start")


def add_voice(client: httpx.Client, path: Path, name: str, language: str, ref_text: str) -> dict:
    mime = {".wav": "audio/wav", ".mp3": "audio/mpeg", ".flac": "audio/flac", ".ogg": "audio/ogg",
            ".m4a": "audio/mp4", ".webm": "audio/webm"}.get(path.suffix.lower(), "application/octet-stream")
    with open(path, "rb") as f:
        r = client.post("/api/voices", files={"file": (path.name, f, mime)},
                        data={"name": name, "consent": "true", "language": language, "ref_text": ref_text})
    if r.status_code >= 400:
        raise RuntimeError(f"adding {path.name} failed: {r.status_code} {r.text[:300]}")
    return r.json()


def generate(client: httpx.Client, voice_id: str | None, text: str, language: str, engine_id: str,
             settings: dict | None = None, limit: float = 1800) -> dict:
    started = time.time()
    r = client.post("/api/generations", json={"voice_id": voice_id, "text": text, "language": language,
                                              "engine_id": engine_id, "settings": settings or {}})
    if r.status_code >= 400:
        raise RuntimeError(f"generation refused: {r.status_code} {r.text[:300]}")
    gen_id = r.json()["id"]
    while True:
        g = client.get(f"/api/generations/{gen_id}").json()
        if g["status"] not in ("queued", "running"):
            g["wall_s"] = round(time.time() - started, 1)
            return g
        if time.time() - started > limit:
            client.post(f"/api/generations/{gen_id}/cancel")
            raise RuntimeError(f"generation took over {limit:.0f} s")
        time.sleep(2)


def fetch_wav(client: httpx.Client, gen_id: str, path: Path) -> Path:
    r = client.get(f"/api/generations/{gen_id}/audio", params={"format": "wav"})
    r.raise_for_status()
    path.write_bytes(r.content)
    return path


def read_audio(path: Path, rate: int | None = None):
    import numpy as np
    import soundfile as sf

    audio, sr = sf.read(str(path), dtype="float32", always_2d=True)
    audio = audio.mean(axis=1)
    if rate and sr != rate:
        import torch
        import torchaudio.functional as F

        audio = F.resample(torch.from_numpy(audio), sr, rate).numpy()
        sr = rate
    return np.ascontiguousarray(audio), sr


_ASR: dict = {}


def transcribe(path: Path, model: str = "openai/whisper-small", language: str | None = None) -> str:
    from transformers import pipeline

    if model not in _ASR:
        _ASR[model] = pipeline("automatic-speech-recognition", model=model, device="cpu")
    audio, sr = read_audio(path, 16000)
    kwargs = {"generate_kwargs": {"language": language, "task": "transcribe"}} if language else {}
    return _ASR[model]({"raw": audio, "sampling_rate": sr}, **kwargs)["text"].strip()


_SV: dict = {}


def speaker_embeddings(paths: list[Path]):
    """Speaker embeddings from Microsoft's WavLM speaker-verification model (cosine ~0.86+ = same speaker)."""
    import torch
    from transformers import AutoFeatureExtractor, WavLMForXVector

    if not _SV:
        _SV["fe"] = AutoFeatureExtractor.from_pretrained("microsoft/wavlm-base-plus-sv")
        _SV["model"] = WavLMForXVector.from_pretrained("microsoft/wavlm-base-plus-sv").eval()
    out = []
    for p in paths:
        audio, _ = read_audio(p, 16000)
        inputs = _SV["fe"](audio, sampling_rate=16000, return_tensors="pt")
        with torch.no_grad():
            emb = _SV["model"](**inputs).embeddings[0]
        out.append(torch.nn.functional.normalize(emb, dim=-1))
    return out


def cosine(a, b) -> float:
    return round(float((a * b).sum()), 3)


def char_error_rate(ref: str, hyp: str) -> float:
    import unicodedata

    def norm(s: str) -> str:
        s = unicodedata.normalize("NFC", s)
        return "".join(ch for ch in s if not unicodedata.category(ch).startswith(("P", "Z", "S")))

    a, b = norm(ref), norm(hyp)
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return round(prev[-1] / max(len(a), 1), 3)


def print_image(name: str, png_or_jpeg: bytes) -> None:
    """Print a picture into the job log so it can be read back without artifact storage."""
    data = base64.b64encode(png_or_jpeg).decode()
    print(f"===IMG {name} {len(data)}")
    for i in range(0, len(data), 4000):
        print("IMGDATA " + data[i:i + 4000])
    print(f"===ENDIMG {name}")


def write_report(out: Path, name: str, report: dict) -> None:
    out.mkdir(parents=True, exist_ok=True)
    (out / f"{name}.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"===== {name}.json")
    print(json.dumps(report, indent=2, ensure_ascii=True))
