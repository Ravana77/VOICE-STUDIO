"""Model files: python -m voice_studio.models [list | download ENGINE_ID]

Downloads go into the project's models/ folder (or VOICE_STUDIO_MODELS_DIR),
never into the user profile. Generation itself never uses the internet.
"""

from __future__ import annotations

import sys

from .engines import available_engines, get_engine


def main(argv: list[str]) -> int:
    if not argv or argv[0] == "list":
        for engine in available_engines():
            info = engine.info()
            ready, reason = engine.availability()
            print(f"{info.id:10} {'ready' if ready else 'not ready':10} {reason}")
        return 0
    if argv[0] == "download" and len(argv) == 2:
        try:
            engine = get_engine(argv[1])
        except KeyError:
            print(f"Unknown engine: {argv[1]}")
            return 2
        if not hasattr(engine, "download"):
            print(f"{argv[1]} has no model to download.")
            return 0
        size = getattr(engine, "download_size_mb", None)
        token = None
        if getattr(engine, "needs_account", False):
            import getpass
            import os

            token = os.environ.get("HF_TOKEN") or None
            if token is None:
                print(engine.account_help)
                token = getpass.getpass("Hugging Face read token (hidden, not saved): ").strip() or None
        print(f"Downloading the {engine.info().name} model{f' (about {size / 1000:.1f} GB)' if size else ''} ...")
        try:
            engine.download(token=token) if token else engine.download()
        except Exception as exc:
            print(str(exc) if type(exc).__name__ == "AccountNeeded" else f"Download failed: {type(exc).__name__}: {exc}")
            return 1
        ready, reason = engine.availability()
        print("Done. The model is ready." if ready else f"Downloaded, but not ready yet: {reason}")
        return 0 if ready else 1
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
