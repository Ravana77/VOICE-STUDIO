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
