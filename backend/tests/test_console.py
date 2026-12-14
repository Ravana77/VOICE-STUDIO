import io
import sys

from voice_studio.console import make_console_safe


def test_tamil_prints_on_a_legacy_code_page(monkeypatch):
    raw = io.BytesIO()
    legacy = io.TextIOWrapper(raw, encoding="cp1252")
    monkeypatch.setattr(sys, "stdout", legacy)
    make_console_safe()
    print("gen_text 0 வணக்கம் नमस्ते")  # would raise UnicodeEncodeError on cp1252
    sys.stdout.flush()
    assert "வணக்கம்".encode() in raw.getvalue()
