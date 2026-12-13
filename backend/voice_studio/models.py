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
        print(f"Downloading the {engine.info().name} model{f' (about {size / 1000:.1f} GB)' if size else ''} ...")
        engine.download()
        ready, reason = engine.availability()
        print("Done. The model is ready." if ready else f"Downloaded, but not ready yet: {reason}")
        return 0 if ready else 1
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
