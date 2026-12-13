"""Audio checks and conversion, done with ffmpeg/ffprobe (free, offline).

Files are checked by what they contain (ffprobe), never by their extension.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import wave
from dataclasses import dataclass
from pathlib import Path

import numpy as np

MAX_UPLOAD_BYTES = 50 * 1024 * 1024
MAX_ORIGINAL_SECONDS = 600.0
MIN_REFERENCE_SECONDS = 3.0
MAX_REFERENCE_SECONDS = 15.0
REFERENCE_SAMPLE_RATE = 24_000

# ffprobe format names we accept, mapped to the extension used when storing the original.
_FORMATS = {
    "wav": "wav",
    "mp3": "mp3",
    "flac": "flac",
    "ogg": "ogg",
    "matroska,webm": "webm",
    "mov,mp4,m4a,3gp,3g2,mj2": "m4a",
    "aac": "aac",
}


class AudioError(ValueError):
    """A problem with an audio file that the user can fix (wrong type, too short...)."""


@dataclass(frozen=True)
class AudioInfo:
    duration_s: float
    sample_rate: int
    channels: int
    codec: str
    format_name: str

    @property
    def extension(self) -> str:
        return _FORMATS[self.format_name]


def tools_available() -> bool:
    return shutil.which("ffmpeg") is not None and shutil.which("ffprobe") is not None


def _run(args: list[str], timeout: int = 120) -> subprocess.CompletedProcess:
    if shutil.which(args[0]) is None:
        raise AudioError(f"{args[0]} is not installed, so audio can't be processed. Install ffmpeg and restart Voice Studio.")
    try:
        return subprocess.run(args, capture_output=True, text=True, timeout=timeout, check=False, stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        raise AudioError("Processing the audio took too long and was stopped.")


def probe(path: Path) -> AudioInfo:
    proc = _run(["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)], timeout=30)
    if proc.returncode != 0:
        raise AudioError("This file isn't a readable audio file.")
    data = json.loads(proc.stdout or "{}")
    fmt = data.get("format", {})
    format_name = fmt.get("format_name", "")
    if format_name not in _FORMATS:
        raise AudioError("This audio format isn't supported. Use WAV, MP3, M4A, FLAC, OGG or WebM.")
    audio = [s for s in data.get("streams", []) if s.get("codec_type") == "audio"]
    if not audio:
        raise AudioError("This file has no audio in it.")
    stream = audio[0]
    try:
        duration = float(fmt.get("duration") or stream.get("duration") or 0.0)
    except ValueError:
        duration = 0.0
    if duration <= 0:
        duration = _decoded_duration(path)
    return AudioInfo(
        duration_s=duration,
        sample_rate=int(stream.get("sample_rate", 0) or 0),
        channels=int(stream.get("channels", 0) or 0),
        codec=stream.get("codec_name", ""),
        format_name=format_name,
    )


def _decoded_duration(path: Path) -> float:
    """Browser recordings (WebM) often carry no duration; decode to measure it."""
    try:
        proc = subprocess.run(
            ["ffmpeg", "-nostdin", "-v", "error", "-i", str(path), "-vn", "-ac", "1", "-ar", "8000", "-f", "s16le", "-"],
            capture_output=True, timeout=60, check=False, stdin=subprocess.DEVNULL,
        )
    except subprocess.TimeoutExpired:
        raise AudioError("Processing the audio took too long and was stopped.")
    if proc.returncode != 0:
        raise AudioError("This file isn't a readable audio file.")
    return len(proc.stdout) / 2 / 8000


def make_reference(src: Path, dst: Path, max_seconds: float = MAX_REFERENCE_SECONDS) -> AudioInfo:
    """Convert a voice sample into the clip the models use: mono 24 kHz WAV,
    leading/trailing silence trimmed, loudness evened out, at most max_seconds long."""
    trim = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.15"
    tmp = dst.with_suffix(".trim.wav")
    proc = _run([
        "ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(src), "-vn",
        "-af", f"{trim},areverse,{trim},areverse", "-ac", "1", "-ar", str(REFERENCE_SAMPLE_RATE),
        "-t", f"{max_seconds:.2f}", "-c:a", "pcm_s16le", str(tmp),
    ])
    if proc.returncode != 0 or not tmp.exists():
        tmp.unlink(missing_ok=True)
        raise AudioError("The audio couldn't be converted. The file may be damaged.")
    try:
        audio, rate = read_wav(tmp)
    finally:
        tmp.unlink(missing_ok=True)
    seconds = len(audio) / rate
    if seconds < MIN_REFERENCE_SECONDS:
        raise AudioError(
            f"After removing silence the sample is only {seconds:.1f} seconds. "
            f"Please use at least {MIN_REFERENCE_SECONDS:.0f} seconds of clear speech (5 to 15 is best)."
        )
    write_wav(dst, normalise(audio), rate)
    return probe(dst)


def normalise(audio: np.ndarray, target_dbfs: float = -20.0, peak_dbfs: float = -1.0) -> np.ndarray:
    """Even out loudness: aim for target RMS level without letting peaks pass peak_dbfs."""
    rms = float(np.sqrt(np.mean(np.square(audio)))) if len(audio) else 0.0
    peak = float(np.max(np.abs(audio))) if len(audio) else 0.0
    if rms < 1e-5 or peak <= 0:
        return audio
    gain = min(10 ** (target_dbfs / 20) / rms, 10 ** (peak_dbfs / 20) / peak)
    return (audio * gain).astype(np.float32)


def read_wav(path: Path) -> tuple[np.ndarray, int]:
    """Read a 16-bit PCM WAV into float32 mono."""
    with wave.open(str(path), "rb") as wav:
        if wav.getsampwidth() != 2:
            raise AudioError("Unexpected WAV sample format.")
        rate = wav.getframerate()
        channels = wav.getnchannels()
        data = np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2").astype(np.float32) / 32768.0
    if channels > 1:
        data = data.reshape(-1, channels).mean(axis=1)
    return data, rate


def write_wav(path: Path, audio: np.ndarray, sample_rate: int) -> float:
    """Save float audio (-1..1) as 16-bit mono WAV. Returns the duration in seconds."""
    audio = np.nan_to_num(np.asarray(audio, dtype=np.float32).reshape(-1), nan=0.0, posinf=1.0, neginf=-1.0)
    if audio.size == 0:
        raise AudioError("The speech engine returned no audio.")
    pcm = (np.clip(audio, -1.0, 1.0) * 32767.0).astype("<i2")
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".part")
    with wave.open(str(tmp), "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(sample_rate)
        wav.writeframes(pcm.tobytes())
    tmp.replace(path)
    return len(pcm) / float(sample_rate)


def export_mp3(src: Path, dst: Path, bitrate_kbps: int = 192) -> Path:
    if dst.exists() and dst.stat().st_mtime >= src.stat().st_mtime:
        return dst
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_suffix(".part.mp3")
    proc = _run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(src), "-codec:a", "libmp3lame", "-b:a", f"{bitrate_kbps}k", str(tmp)])
    if proc.returncode != 0:
        tmp.unlink(missing_ok=True)
        raise AudioError("MP3 export failed. Your ffmpeg may be missing the MP3 encoder; WAV download still works.")
    tmp.replace(dst)
    return dst
