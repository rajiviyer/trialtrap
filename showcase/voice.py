"""
Voice the narration with Piper (offline). One WAV per beat, plus timings.

Usage: python showcase/voice.py <voice.onnx>
Writes showcase/build/voice/<scene>-<beat>.wav and timings.json:
  {scene: {beats: [{file, seconds, lines: [[start, end, text]]}]}}
"""
import json
import sys
import wave
from pathlib import Path

import numpy as np
from piper import PiperVoice, SynthesisConfig

HERE = Path(__file__).parent
GAP = 0.28  # pause between sentences inside a beat, seconds
# How to say it (captions keep the written form).
SAY = [('GPT-5.4', 'G P T five point four'), ('Gemini 3.8', 'Gemini three point eight'), ('JSON', 'Jason'),
       ('TrialTrap', 'Trial Trap'), ('word for word', 'word for word')]


def spoken(text: str) -> str:
    for a, b in SAY:
        text = text.replace(a, b)
    return text


def main() -> None:
    scenes = json.loads((HERE / 'narration.json').read_text(encoding='utf8'))
    voice = PiperVoice.load(sys.argv[1])
    out = HERE / 'build' / 'voice'
    out.mkdir(parents=True, exist_ok=True)
    rate = voice.config.sample_rate
    config = SynthesisConfig(length_scale=1.02, noise_scale=0.6, noise_w_scale=0.75)
    timings = {}
    for scene in scenes:
        beats = []
        for b, lines in enumerate(scene['beats']):
            parts, spans, t = [], [], 0.0
            for i, text in enumerate(lines):
                audio = np.concatenate([c.audio_int16_array for c in voice.synthesize(spoken(text), config)])
                spans.append([round(t, 3), round(t + len(audio) / rate, 3), text])
                parts.append(audio)
                t += len(audio) / rate
                if i < len(lines) - 1:
                    parts.append(np.zeros(int(GAP * rate), dtype=np.int16))
                    t += GAP
            pcm = np.concatenate(parts)
            name = f"{scene['id']}-{b}.wav"
            with wave.open(str(out / name), 'wb') as w:
                w.setnchannels(1)
                w.setsampwidth(2)
                w.setframerate(rate)
                w.writeframes(pcm.tobytes())
            beats.append({'file': name, 'seconds': round(len(pcm) / rate, 3), 'lines': spans})
        timings[scene['id']] = {'type': scene['type'], 'beats': beats}
        print(f"{scene['id']}: " + ', '.join(f"{b['seconds']:.1f}s" for b in beats))
    (out / 'timings.json').write_text(json.dumps(timings, indent=2), encoding='utf8')


if __name__ == '__main__':
    main()
