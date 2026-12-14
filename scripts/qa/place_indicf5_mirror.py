"""Test-machine only: put IndicF5's files where Voice Studio looks for them, taken from a public,
ungated copy of the repository, but only if every file is byte-identical to the official one.

The official ai4bharat/IndicF5 (MIT) needs a Hugging Face account to download. Its file
listing (with each file's SHA-256) is public, so the copy is checked against it first.
The app itself always downloads from the official repository.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

from voice_studio.engines import f5, indicf5  # noqa: E402

MIRRORS = ["raajain/IndicF5", "AbhishekDelMundu/IndicF5", "6Morpheus6/IndicF5"]
EXTRA = ["prompts/PAN_F_HAPPY_00001.wav", "README.md"]


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def git_blob_sha(path: Path) -> str:
    data = path.read_bytes()
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--models", default=str(ROOT / "models"))
    ap.add_argument("--out", default="qa-out")
    args = ap.parse_args()
    from huggingface_hub import HfApi, hf_hub_download

    api = HfApi()
    report: dict = {}
    official = {}
    info = api.model_info(indicf5.REPO, files_metadata=True)
    for s in info.siblings:
        official[s.rfilename] = {"sha256": s.lfs.sha256 if s.lfs else None, "blob": s.blob_id, "size": s.size}
    report["official_revision"] = info.sha
    report["official_files"] = {k: official.get(k) for k in (indicf5.MODEL_FILE, indicf5.VOCAB_FILE)}

    tmp = Path(args.out) / "indicf5-download"
    chosen = None
    for mirror in MIRRORS:
        try:
            m = api.model_info(mirror, files_metadata=True)
        except Exception as exc:  # noqa: BLE001
            report.setdefault("mirrors_skipped", {})[mirror] = str(exc)[:200]
            continue
        theirs = {s.rfilename: (s.lfs.sha256 if s.lfs else None, s.blob_id) for s in m.siblings}
        same = (theirs.get(indicf5.MODEL_FILE, (None,))[0] == official[indicf5.MODEL_FILE]["sha256"]
                and theirs.get(indicf5.VOCAB_FILE, (None, None))[1] == official[indicf5.VOCAB_FILE]["blob"])
        report.setdefault("mirrors_checked", {})[mirror] = same
        if same:
            chosen = mirror
            break
    if not chosen:
        report["placed"] = False
        print(json.dumps(report, indent=2))
        return 1

    files = {}
    for name in (indicf5.MODEL_FILE, indicf5.VOCAB_FILE, *EXTRA):
        files[name] = Path(hf_hub_download(chosen, name, local_dir=str(tmp)))
    # Check the downloaded bytes too, not just the listing.
    assert sha256(files[indicf5.MODEL_FILE]) == official[indicf5.MODEL_FILE]["sha256"], "model hash mismatch"
    assert git_blob_sha(files[indicf5.VOCAB_FILE]) == official[indicf5.VOCAB_FILE]["blob"], "vocab mismatch"

    cache = indicf5.hf_cache(Path(args.models))
    root = cache / f"models--{indicf5.REPO.replace('/', '--')}"
    (root / "refs").mkdir(parents=True, exist_ok=True)
    (root / "refs" / "main").write_text(info.sha)
    snap = root / "snapshots" / info.sha
    for name in (indicf5.MODEL_FILE, indicf5.VOCAB_FILE):
        dst = snap / name
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(files[name], dst)
    for name in f5.VOCODER_FILES:  # the vocoder is an ordinary public download
        hf_hub_download(f5.VOCODER_REPO, name, cache_dir=str(cache))

    readme = files["README.md"].read_text(encoding="utf-8")
    ref_text = re.search(r'ref_text\s*=\s*"([^"]+)"', readme)
    prompt_dir = Path(args.out) / "indic-prompt"
    prompt_dir.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(files["prompts/PAN_F_HAPPY_00001.wav"], prompt_dir / "punjabi_prompt.wav")
    (prompt_dir / "punjabi_prompt.txt").write_text(ref_text.group(1) if ref_text else "", encoding="utf-8")
    report.update({"placed": True, "copy_used": chosen, "downloaded_bytes_match_official": True,
                   "engine_ready": indicf5.downloaded(Path(args.models)),
                   "prompt_text_found": bool(ref_text)})
    print(json.dumps(report, indent=2, ensure_ascii=True))
    return 0 if report["engine_ready"] else 1


if __name__ == "__main__":
    sys.exit(main())
