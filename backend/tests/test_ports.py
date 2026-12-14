import socket

from voice_studio.__main__ import can_bind, pick_port


def test_skips_a_busy_port():
    with socket.socket() as busy:
        busy.bind(("127.0.0.1", 0))
        busy.listen()
        taken = busy.getsockname()[1]
        assert not can_bind("127.0.0.1", taken)
        chosen = pick_port("127.0.0.1", taken, fixed=False)
        assert chosen is not None and chosen != taken
        assert pick_port("127.0.0.1", taken, fixed=True) is None


def test_second_copy_finds_the_first(tmp_path):
    from voice_studio.__main__ import hold_instance_lock

    first = hold_instance_lock(tmp_path)
    assert first is not None
    import subprocess
    import sys

    code = ("import sys; from pathlib import Path; from voice_studio.__main__ import hold_instance_lock; "
            f"sys.exit(0 if hold_instance_lock(Path(r'{tmp_path}')) is None else 1)")
    assert subprocess.run([sys.executable, "-c", code]).returncode == 0
    first.close()
    assert subprocess.run([sys.executable, "-c", code.replace("is None else 1", "is not None else 1")]).returncode == 0
