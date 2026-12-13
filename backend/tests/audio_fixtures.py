"""Make small test audio files with ffmpeg (no binary files in the repo)."""

from __future__ import annotations

import subprocess
from pathlib import Path

CODECS = {
    "wav": ["-c:a", "pcm_s16le"],
    "mp3": ["-c:a", "libmp3lame", "-b:a", "128k"],
    "webm": ["-c:a", "libopus", "-b:a", "48k"],
    "m4a": ["-c:a", "aac", "-b:a", "96k"],
    "flac": ["-c:a", "flac"],
    "ogg": ["-c:a", "libvorbis"],
}


def make_tone(path: Path, seconds: float = 8.0, fmt: str = "wav", silent: bool = False) -> Path:
    source = "anullsrc=r=44100:cl=stereo" if silent else f"sine=frequency=330:sample_rate=44100:duration={seconds}"
    args = ["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", source]
    if silent:
        args += ["-t", str(seconds)]
    args += [*CODECS[fmt], str(path)]
    subprocess.run(args, check=True, stdin=subprocess.DEVNULL, timeout=60)
    return path
