"""
Original background music for the showcase: a calm, modern, forward-moving bed (Fmaj7 - Am7 - Dm7 - Bbmaj7),
played with real instrument samples from the GeneralUser GS SoundFont.

Usage: python showcase/music.py <seconds> <GeneralUser-GS.sf2>
Writes showcase/build/music.wav (48 kHz stereo float).
"""
import sys
import wave
from pathlib import Path

import numpy as np
import tinysoundfont

SR = 48000
BPM = 98
BEAT = 60 / BPM
BAR = 4 * BEAT
OUT = Path(__file__).parent / 'build' / 'music.wav'

# chords as MIDI notes (voiced around middle C), with bass roots
CHORDS = [
    ([53, 57, 60, 64], 41),  # Fmaj7
    ([52, 57, 60, 64], 45),  # Am7 (E A C G -> keep smooth voice leading)
    ([53, 57, 60, 62], 38),  # Dm7
    ([53, 58, 62, 65], 46),  # Bbmaj7
]
CHORDS[1] = ([52, 55, 57, 60], 45)  # Am7: E G A C


class Part:
    def __init__(self, preset: int, gain: float, pan: float = 0.0, drums: bool = False, seed: int = 0):
        self.preset, self.gain, self.pan, self.drums = preset, gain, pan, drums
        self.events = []
        self.rng = np.random.default_rng(seed)

    def note(self, t: float, dur: float, key: int, vel: int) -> None:
        t = max(0.0, t + float(self.rng.normal(0, 0.006)))
        v = int(np.clip(vel + self.rng.normal(0, 3), 1, 127))
        self.events.append((t, 1, 'on', key, v))
        if not self.drums:
            self.events.append((t + dur, 0, 'off', key, 0))

    def render(self, frames: int, sf: bytes) -> np.ndarray:
        synth = tinysoundfont.Synth(samplerate=SR)
        sfid = synth.sfload(sf)
        synth.program_select(0, sfid, 128 if self.drums else 0, self.preset, is_drums=self.drums)
        out = np.zeros((frames, 2), np.float32)
        pos = 0
        for t, _, kind, key, vel in sorted(self.events, key=lambda e: (e[0], e[1])):
            i = min(frames, max(pos, int(t * SR)))
            if i > pos:
                out[pos:i] = np.frombuffer(synth.generate(i - pos), np.float32).reshape(-1, 2)
                pos = i
            if kind == 'on':
                synth.noteon(0, key, vel)
            else:
                synth.noteoff(0, key)
        if pos < frames:
            out[pos:] = np.frombuffer(synth.generate(frames - pos), np.float32).reshape(-1, 2)
        s = out.T.copy()
        s[0] *= np.cos((self.pan + 1) * np.pi / 4) * np.sqrt(2)
        s[1] *= np.sin((self.pan + 1) * np.pi / 4) * np.sqrt(2)
        return s * self.gain


def compose(seconds: float) -> list:
    bars = int(np.ceil((seconds + 1) / BAR))
    pad = Part(89, 0.55, -0.2, seed=1)       # warm pad
    keys = Part(4, 0.50, 0.15, seed=2)       # electric piano
    arp = Part(108, 0.32, 0.35, seed=3)      # kalimba
    bass = Part(33, 0.70, 0.0, seed=4)       # fingered bass
    drums = Part(0, 0.42, 0.0, drums=True, seed=5)
    for b in range(bars):
        t0 = b * BAR
        chord, root = CHORDS[b % 4]
        last = b == bars - 1
        intro = b < 2
        # pad: whole-bar chord
        for k in chord:
            pad.note(t0, BAR * (2.5 if last else 1.02), k, 52)
        if last:
            bass.note(t0, BAR * 2, root, 70)
            keys.note(t0, BAR * 2, chord[0] + 12, 40)
            break
        # electric piano: syncopated stabs (1, 2&, 4)
        for beat in (0, 1.5, 3):
            for k in chord[1:]:
                keys.note(t0 + beat * BEAT, BEAT * 0.9, k + 12, 46 if not intro else 34)
        # kalimba arpeggio in 8ths
        pattern = [0, 2, 1, 3, 2, 1, 3, 2]
        for i, p in enumerate(pattern):
            arp.note(t0 + i * BEAT / 2, BEAT * 0.45, chord[p] + 24, 54 if i % 2 == 0 else 42)
        if intro:
            continue
        # bass: 1, 2&, 3&
        for beat, vel in ((0, 84), (1.5, 66), (2.5, 72)):
            bass.note(t0 + beat * BEAT, BEAT * 0.8, root, vel)
        # drums: soft kick 1 & 3, clap 2 & 4, closed hat 8ths
        for beat in (0, 2):
            drums.note(t0 + beat * BEAT, 0.1, 36, 78)
        drums.note(t0 + 2.75 * BEAT, 0.1, 36, 50)
        for beat in (1, 3):
            drums.note(t0 + beat * BEAT, 0.1, 39, 52)
        for i in range(8):
            drums.note(t0 + i * BEAT / 2, 0.05, 42, 40 if i % 2 else 52)
    return [pad, keys, arp, bass, drums]


def main() -> None:
    seconds = float(sys.argv[1])
    sf = Path(sys.argv[2]).read_bytes()
    total = seconds + 4
    frames = int(total * SR)
    mix = sum(p.render(frames, sf) for p in compose(seconds))
    # gentle room: two short feedback delays for width
    for d, g in ((0.031, 0.22), (0.047, 0.18)):
        n = int(d * SR)
        mix[0, n:] += g * mix[1, :-n]
        mix[1, n:] += g * mix[0, :-n]
    mix = mix[:, : int(seconds * SR)]
    fade = int(3.0 * SR)
    mix[:, -fade:] *= np.linspace(1, 0, fade) ** 2
    mix[:, : int(0.8 * SR)] *= np.linspace(0, 1, int(0.8 * SR))
    mix /= np.max(np.abs(mix)) + 1e-9
    mix *= 0.89
    OUT.parent.mkdir(parents=True, exist_ok=True)
    pcm = (mix.T * 32767).astype(np.int16)
    with wave.open(str(OUT), 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    print(f'music: {seconds:.1f}s -> {OUT}')


if __name__ == '__main__':
    main()
