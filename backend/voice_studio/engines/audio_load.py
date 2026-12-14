"""Read reference audio without TorchCodec.

Recent torchaudio releases hand ``torchaudio.load`` to TorchCodec, whose
Windows build needs the FFmpeg *shared* DLLs. Most Windows computers (and the
usual FFmpeg downloads) don't have them, so F5-TTS would fail the moment it
reads the reference clip. Voice Studio always stores references as WAV, which
soundfile reads directly, so the speech engines swap in this loader.
"""

from __future__ import annotations

_MARK = "_voice_studio_soundfile"


def soundfile_load(uri, frame_offset: int = 0, num_frames: int = -1, normalize: bool = True,
                   channels_first: bool = True, *args, **kwargs):
    """A drop-in for ``torchaudio.load`` that reads with soundfile."""
    import soundfile as sf
    import torch

    stop = None if num_frames is None or num_frames < 0 else frame_offset + num_frames
    data, sr = sf.read(uri, start=frame_offset, stop=stop, dtype="float32", always_2d=True)
    tensor = torch.from_numpy(data.copy())  # (frames, channels)
    if channels_first:
        tensor = tensor.transpose(0, 1).contiguous()
    return tensor, sr


def use_soundfile_loader() -> None:
    """Point ``torchaudio.load`` at :func:`soundfile_load` for this process."""
    import torchaudio

    if getattr(torchaudio.load, _MARK, False):
        return
    original = torchaudio.load

    def load(uri, *args, **kwargs):
        try:
            return soundfile_load(uri, *args, **kwargs)
        except Exception:
            # Not something soundfile can read; fall back to torchaudio's own.
            return original(uri, *args, **kwargs)

    setattr(load, _MARK, True)
    torchaudio.load = load
