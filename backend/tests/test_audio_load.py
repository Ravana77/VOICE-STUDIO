import numpy as np
import pytest

sf = pytest.importorskip("soundfile", reason="needs the speech engine packages")
torchaudio = pytest.importorskip("torchaudio", reason="needs the speech engine packages")

from voice_studio.engines import audio_load


def test_reads_wav_without_torchcodec(tmp_path, monkeypatch):
    path = tmp_path / "ref.wav"
    sf.write(path, np.stack([np.linspace(-0.5, 0.5, 2400)] * 2, axis=1), 24000)

    def broken(*args, **kwargs):
        raise OSError("Could not load libtorchcodec")

    monkeypatch.setattr(torchaudio, "load", broken)
    audio_load.use_soundfile_loader()
    audio, sr = torchaudio.load(str(path))
    assert sr == 24000
    assert tuple(audio.shape) == (2, 2400)
    assert str(audio.dtype) == "torch.float32"

    part, _ = torchaudio.load(str(path), frame_offset=100, num_frames=50, channels_first=False)
    assert tuple(part.shape) == (50, 2)

    # Installing twice keeps a single wrapper.
    first = torchaudio.load
    audio_load.use_soundfile_loader()
    assert torchaudio.load is first


def test_falls_back_for_unreadable_files(tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(torchaudio, "load", lambda uri, *a, **k: calls.append(uri) or ("orig", 1))
    audio_load.use_soundfile_loader()
    assert torchaudio.load(str(tmp_path / "missing.xyz")) == ("orig", 1)
    assert calls
