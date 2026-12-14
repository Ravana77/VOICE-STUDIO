"""Make console output safe on Windows.

Windows consoles often use a legacy code page. Speech libraries print the text
they speak, and Tamil or Hindi text would then raise UnicodeEncodeError and fail
the clip. Output is switched to UTF-8, and anything unprintable is replaced.
"""

from __future__ import annotations

import sys


def make_console_safe() -> None:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass  # not a normal text stream (for example under a test runner)
