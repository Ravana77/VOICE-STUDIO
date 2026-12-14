

def test_cut_at_pause_prefers_the_last_pause():
    import numpy as np

    from voice_studio.audio import cut_at_pause

    rate = 24000
    t = np.arange(int(rate * 1.0)) / rate
    word = (0.3 * np.sin(2 * np.pi * 220 * t)).astype(np.float32)
    gap = np.zeros(int(rate * 0.4), dtype=np.float32)
    # speech 0-1, pause, ... words at 1.4-2.4, 2.8-3.8 ... continuing past 12 s
    audio = np.concatenate([np.concatenate([word, gap]) for _ in range(12)])
    out = cut_at_pause(audio, rate, 12.0)
    seconds = len(out) / rate
    assert 10.0 < seconds <= 12.0
    # cut lands inside a pause: the last kept 50 ms before the fade are silent
    assert np.abs(out[-int(rate * 0.08):-int(rate * 0.03)]).max() < 1e-3


def test_cut_without_pause_is_a_hard_cut_with_fade():
    import numpy as np

    from voice_studio.audio import cut_at_pause

    rate = 24000
    audio = (0.3 * np.sin(2 * np.pi * 220 * np.arange(rate * 20) / rate)).astype(np.float32)
    out = cut_at_pause(audio, rate, 12.0)
    assert len(out) == rate * 12
    assert abs(out[-1]) < 1e-3
