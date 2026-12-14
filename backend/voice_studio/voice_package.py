"""Voice packages (.vsvoice): one voice profile in a single file, shared by the desktop and
mobile apps for moving a voice between devices (share sheet, USB, cloud drive of the user's
choosing). A zip with manifest.json and the voice sample.

manifest.json:
  format "voice-studio-voice", version 1, name, language, accent, gender_label, description,
  ref_text, consent_confirmed_at, created_at, sample (file name inside the zip), exported_by
Readers accept unknown extra keys, so later versions can add fields.
"""

from __future__ import annotations

import io
import json
import re
import zipfile
from pathlib import Path

FORMAT = "voice-studio-voice"
VERSION = 1
MAX_PACKAGE_BYTES = 60 * 1024 * 1024
SAMPLE_NAME = re.compile(r"^sample\.(wav|mp3|m4a|aac|flac|ogg|webm|opus|caf|3gp)$")
TEXT_LIMITS = {"name": 80, "language": 8, "accent": 60, "gender_label": 40, "description": 500, "ref_text": 1000,
               "consent_confirmed_at": 40, "created_at": 40}


class PackageError(ValueError):
    pass


def build(voice: dict, sample: Path, exported_by: str) -> bytes:
    manifest = {"format": FORMAT, "version": VERSION, "sample": "sample" + sample.suffix.lower(), "exported_by": exported_by}
    for key in TEXT_LIMITS:
        manifest[key] = str(voice.get(key) or "")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("manifest.json", json.dumps(manifest, indent=2, ensure_ascii=False))
        z.write(sample, manifest["sample"])
    return buf.getvalue()


def read(data: bytes) -> tuple[dict, str, bytes]:
    """Returns (manifest, sample file name, sample bytes). Raises PackageError with a plain message."""
    if len(data) > MAX_PACKAGE_BYTES:
        raise PackageError("This voice file is larger than 60 MB.")
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        raise PackageError("This isn't a Voice Studio voice file.")
    with z:
        names = z.namelist()
        if "manifest.json" not in names:
            raise PackageError("This isn't a Voice Studio voice file.")
        if sum(i.file_size for i in z.infolist()) > MAX_PACKAGE_BYTES or len(names) > 8:
            raise PackageError("This voice file is too large.")
        try:
            manifest = json.loads(z.read("manifest.json").decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            raise PackageError("This voice file is damaged.")
        if not isinstance(manifest, dict) or manifest.get("format") != FORMAT:
            raise PackageError("This isn't a Voice Studio voice file.")
        if not isinstance(manifest.get("version"), int) or manifest["version"] > VERSION:
            raise PackageError("This voice file was made by a newer Voice Studio. Please update this app.")
        sample = str(manifest.get("sample", ""))
        if not SAMPLE_NAME.match(sample) or sample not in names:
            raise PackageError("This voice file has no usable voice sample.")
        clean = {}
        for key, limit in TEXT_LIMITS.items():
            value = manifest.get(key, "")
            clean[key] = (value if isinstance(value, str) else "").strip()[:limit]
        if not clean["name"]:
            raise PackageError("This voice file has no name.")
        return clean, sample, z.read(sample)
