"""Synthesise Ash's soft prayer-time chime (src-tauri/resources/chime.wav).

Two gentle bell-like notes (a major sixth apart), sine partials with
exponential decay, 22.05 kHz mono 16-bit, about 1.6 s. Quiet by design.
"""
import math
import struct
import wave
from pathlib import Path

RATE = 22050
out = Path(__file__).resolve().parent.parent / "src-tauri" / "resources" / "chime.wav"


def bell(freq, start, length, amp):
    partials = [(1.0, 1.0), (2.0, 0.28), (3.01, 0.12), (4.2, 0.05)]
    samples = []
    for i in range(int(length * RATE)):
        t = i / RATE
        env = math.exp(-t * 3.2) * min(1.0, t / 0.006)
        v = sum(a * math.sin(2 * math.pi * freq * m * t) * math.exp(-t * m * 0.8) for m, a in partials)
        samples.append((start + i, amp * env * v))
    return samples


total = int(1.7 * RATE)
buf = [0.0] * total
for note in (bell(659.25, 0, 1.6, 0.22), bell(1108.73, int(0.18 * RATE), 1.45, 0.16)):
    for idx, v in note:
        if idx < total:
            buf[idx] += v
peak = max(abs(v) for v in buf) or 1.0
scale = 0.42 / peak
with wave.open(str(out), "wb") as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(RATE)
    w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, v * scale)) * 32767)) for v in buf))
print(f"wrote {out} ({out.stat().st_size} bytes)")
