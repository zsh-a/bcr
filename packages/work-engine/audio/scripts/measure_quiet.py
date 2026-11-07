"""Shared silence measurement for audio gates and the resampling loop.

Import `longest_quiet` for in-process checks; run as a CLI to measure one
audio file and print a JSON record. The threshold matches check-audio.py:
samples below -45 dB RMS count as quiet.
"""

import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

QUIET_DB = -45


def longest_quiet(signal, rate):
    hop = rate // 200
    count = len(signal) // hop
    rms = np.sqrt(np.mean(signal[: count * hop].reshape(-1, hop) ** 2, axis=1))
    best = current = 0
    for quiet in rms < 10 ** (QUIET_DB / 20):
        current = current + 1 if quiet else 0
        best = max(best, current)
    return round(best * hop / rate, 4)


def measure(path):
    signal, rate = sf.read(path, dtype='float32')
    if signal.ndim > 1:
        signal = signal.mean(axis=1)
    return {
        'file': str(path),
        'sha256': hashlib.sha256(Path(path).read_bytes()).hexdigest(),
        'sampleRate': rate,
        'quietBelowDb': QUIET_DB,
        'longestQuietSeconds': longest_quiet(signal, rate),
    }


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('usage: measure_quiet.py <audio-file>')
    print(json.dumps(measure(sys.argv[1]), ensure_ascii=False))
