"""Build the Windows download: dist/VoiceStudio-<version>-windows.zip

python scripts/make_release.py   (run after `npm run build` in frontend/)

Includes the prebuilt interface, so the user doesn't need Node.js. Never includes
data/, models/, .venv/, recordings or tests. Publishing is a separate, manual step.
"""

from __future__ import annotations

import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FILES = [
    "README.md", "INSTALLATION.md", "THIRD_PARTY_LICENCES.md", "MODEL_COMPARISON.md",
    "setup.ps1", "start.ps1", "download-model.ps1", "Voice Studio.cmd", "scripts/check_hardware.ps1",
    "backend/requirements.txt", "backend/requirements-engine.txt",
]
TREES = ["backend/voice_studio", "frontend/dist"]
SKIP = re.compile(r"(__pycache__|\.pyc$|\.wav$|\.mp3$|\.safetensors$|\.onnx$|\.pt$)")


def main() -> int:
    version = re.search(r'__version__ = "([^"]+)"', (ROOT / "backend/voice_studio/__init__.py").read_text()).group(1)
    if not (ROOT / "frontend/dist/index.html").exists():
        print("Build the interface first: cd frontend && npm run build")
        return 1
    out = ROOT / "dist" / f"VoiceStudio-{version}-windows.zip"
    out.parent.mkdir(exist_ok=True)
    prefix = f"VoiceStudio-{version}"
    count = 0
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for rel in FILES:
            z.write(ROOT / rel, f"{prefix}/{rel}")
            count += 1
        for tree in TREES:
            for path in sorted((ROOT / tree).rglob("*")):
                rel = path.relative_to(ROOT).as_posix()
                if path.is_file() and not SKIP.search(rel):
                    z.write(path, f"{prefix}/{rel}")
                    count += 1
    print(f"{out.relative_to(ROOT)}: {count} files, {out.stat().st_size / 1024:.0f} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
