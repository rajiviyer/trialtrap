"""
Edit the showcase: recorded frames + voice + music -> showcase/build/out/trialtrap-showcase.mp4
(plus .srt captions, chapters.txt and thumbnail.jpg).

Usage: python showcase/edit.py <GeneralUser-GS.sf2>
Needs: showcase/build/rec/scenes.json (record.mjs), showcase/build/voice/timings.json (voice.py), ffmpeg with libass.
"""
import json
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

HERE = Path(__file__).parent
BUILD = HERE / 'build'
REC = BUILD / 'rec'
OUT = BUILD / 'out'
FPS = 30
XF = 0.6  # crossfade between scenes
SR = 48000
SIDE = 430  # side panel width: demo captions are centred over the page, not the panel


def run(args, cwd=None):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *args], check=True, cwd=cwd)


# ------------------------------------------------------------ time warps
def warp_fn(warps):
    """real time -> output time, given compressed/stretched intervals [a,b] -> out seconds."""
    ws = sorted(warps, key=lambda w: w['a'])

    def f(t):
        shift = 0.0
        for w in ws:
            a, b, o = w['a'], w['b'], w['out']
            if t <= a:
                break
            if t >= b:
                shift += (b - a) - o
            else:
                return a - shift + (t - a) * o / (b - a)
        return t - shift

    def inv(u):
        shift = 0.0
        for w in ws:
            a, b, o = w['a'], w['b'], w['out']
            ua = a - shift
            if u <= ua:
                break
            if u >= ua + o:
                shift += (b - a) - o
            else:
                return a + (u - ua) * (b - a) / o
        return u + shift

    return f, inv


# ------------------------------------------------------------ audio helpers
def read_audio(path: Path) -> np.ndarray:
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'],
                         check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).T.copy()


def place(track, x, at):
    i = int(round(at * SR))
    n = min(x.shape[1], track.shape[1] - i)
    if n > 0:
        track[:, i:i + n] += x[:, :n]


def smooth(x, seconds):
    k = max(1, int(seconds * SR))
    c = np.concatenate([[0.0], np.cumsum(np.pad(x.astype(np.float64), (k // 2, k - k // 2), mode='edge'))])
    return ((c[k:] - c[:-k]) / k)[: len(x)]


# ------------------------------------------------------------ captions
def chunks(text, start, end, limit=58):
    """Split a sentence group into caption chunks, timed by character share."""
    words, out, cur = text.split(), [], ''
    for w in words:
        if cur and len(cur) + 1 + len(w) > limit:
            out.append(cur)
            cur = w
        else:
            cur = f'{cur} {w}'.strip()
        if cur.endswith(('.', '?', '!')) and len(cur) > limit * 0.45:
            out.append(cur)
            cur = ''
    if cur:
        out.append(cur)
    total = sum(len(c) for c in out)
    t, res = start, []
    for c in out:
        d = (end - start) * len(c) / total
        res.append((t, t + d, c))
        t += d
    return res


def ts_ass(t):
    h, r = divmod(t, 3600)
    m, s = divmod(r, 60)
    return f'{int(h)}:{int(m):02d}:{s:05.2f}'


def ts_srt(t):
    ms = int(round(t * 1000))
    h, r = divmod(ms, 3600000)
    m, r = divmod(r, 60000)
    s, ms = divmod(r, 1000)
    return f'{h:02d}:{m:02d}:{s:02d},{ms:03d}'


# ------------------------------------------------------------ main
def main():
    sf2 = sys.argv[1]
    OUT.mkdir(parents=True, exist_ok=True)
    narration = json.loads((HERE / 'narration.json').read_text(encoding='utf8'))
    timings = json.loads((BUILD / 'voice' / 'timings.json').read_text(encoding='utf8'))
    scenes = json.loads((REC / 'scenes.json').read_text(encoding='utf8'))

    plan = []  # per scene: dur, voice placements (local output time), type
    for n in narration:
        sid = n['id']
        s = scenes[sid]
        f, inv = warp_fn(s['warps'])
        beats = timings[sid]['beats']
        voices, prev_end = [], 0.0
        for i, b in enumerate(beats):
            at = max(f(s['marks'][i]), prev_end + 0.15)
            if at - f(s['marks'][i]) > 0.4:
                print(f'  note: {sid} beat {i} pushed {at - f(s["marks"][i]):.1f}s later to avoid overlap')
            voices.append((at, b))
            prev_end = at + b['seconds']
        dur = max(f(s['end']), prev_end + 0.6)
        plan.append({'id': sid, 'type': n['type'], 'dur': dur, 'inv': inv, 'voices': voices, 'scene': s})
        print(f'{sid:8s} {dur:6.1f}s  (real {s["end"]:.1f}s, warps {len(s["warps"])})')

    # 1) one clip per scene, sampled at FPS on the output timeline
    clips = []
    for p in plan:
        frames = p['scene']['frames']
        times = [fr['t'] for fr in frames]
        lst = OUT / f'{p["id"]}.txt'
        n = int(round(p['dur'] * FPS))
        seq, j = [], 0
        for k in range(n):
            t = p['inv'](k / FPS)
            while j + 1 < len(times) and times[j + 1] <= t:
                j += 1
            seq.append(j)
        lines, k = [], 0
        while k < n:
            m = k
            while m + 1 < n and seq[m + 1] == seq[k]:
                m += 1
            path = (REC / p['id'] / frames[seq[k]]['file']).as_posix()
            lines += [f"file '{path}'", f'duration {(m - k + 1) / FPS:.5f}']
            k = m + 1
        lines.append(f"file '{(REC / p['id'] / frames[seq[-1]]['file']).as_posix()}'")
        lst.write_text('\n'.join(lines), encoding='utf8')
        clip = OUT / f'{p["id"]}.mp4'
        run(['-f', 'concat', '-safe', '0', '-i', str(lst), '-vf', f'fps={FPS},scale=1920:1080:flags=lanczos,format=yuv420p',
             '-t', f'{p["dur"]:.3f}', '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', str(clip)])
        clips.append(clip)
        print('  clip', clip.name)

    # 2) join with crossfades
    starts, t = [], 0.0
    for p in plan:
        starts.append(t)
        t += p['dur'] - XF
    total = starts[-1] + plan[-1]['dur']
    inputs = sum((['-i', str(c)] for c in clips), [])
    graph, last = '', '0:v'
    for i in range(1, len(clips)):
        graph += f'[{last}][{i}:v]xfade=transition=fade:duration={XF}:offset={starts[i]:.3f}[j{i}];'
        last = f'j{i}'
    joined = OUT / 'video-only.mp4'
    run([*inputs, '-filter_complex', graph.rstrip(';'), '-map', f'[{last}]', '-c:v', 'libx264', '-preset', 'medium',
         '-crf', '16', '-pix_fmt', 'yuv420p', str(joined)])
    print(f'joined: {total:.1f}s')

    # 3) audio: voice + ducked music
    n = int(np.ceil((total + 0.5) * SR))
    voice = np.zeros((2, n), np.float32)
    cues = []  # (start, end, text, type)
    for p, st in zip(plan, starts):
        for at, b in p['voices']:
            x = read_audio(BUILD / 'voice' / b['file'])
            place(voice, x * 0.95, st + at)
            for s0, s1, text in b['lines']:
                cues.append((st + at + s0, st + at + s1, text, p['type']))
    subprocess.run([sys.executable, str(HERE / 'music.py'), f'{total + 0.5:.2f}', sf2], check=True)
    music = read_audio(BUILD / 'music.wav')
    music = np.pad(music, ((0, 0), (0, max(0, n - music.shape[1]))))[:, :n]
    env = smooth((np.abs(voice).max(axis=0) > 0.01).astype(np.float32), 0.35)
    env = np.clip(smooth(env, 0.35) * 1.6, 0, 1)
    duck = 0.34 - 0.24 * env  # music: 0.34 alone, ~0.10 under the voice
    mix = voice + music * duck
    mix /= max(1.0, np.max(np.abs(mix)) / 0.95)
    wav = OUT / 'mix.wav'
    with wave.open(str(wav), 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((mix.T * 32767).astype(np.int16).tobytes())

    # 4) captions (burned-in ASS + .srt for YouTube)
    ass = ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1920', 'PlayResY: 1080', 'WrapStyle: 0', '',
           '[V4+ Styles]',
           'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, '
           'ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
           'Style: Card,Segoe UI Semibold,44,&H00FFFFFF,&H00FFFFFF,&H64100A0A,&H8C100A0A,0,0,0,0,100,100,0,0,3,14,0,2,200,200,56,1',
           f'Style: Demo,Segoe UI Semibold,40,&H00FFFFFF,&H00FFFFFF,&H50100A0A,&H50100A0A,0,0,0,0,100,100,0,0,3,14,0,2,60,{SIDE + 60},44,1',
           '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text']
    srt, k = [], 1
    for s0, s1, text, typ in cues:
        for c0, c1, c in chunks(text, s0, s1):
            ass.append(f'Dialogue: 0,{ts_ass(c0)},{ts_ass(c1 + 0.05)},{"Card" if typ == "card" else "Demo"},,0,0,0,,{c}')
            srt += [str(k), f'{ts_srt(c0)} --> {ts_srt(c1)}', c, '']
            k += 1
    (OUT / 'captions.ass').write_text('\n'.join(ass), encoding='utf8')
    (OUT / 'trialtrap-showcase.srt').write_text('\n'.join(srt), encoding='utf8')

    # 5) final: video + captions + audio (loudness -14 LUFS for YouTube)
    final = OUT / 'trialtrap-showcase.mp4'
    run(['-i', 'video-only.mp4', '-i', 'mix.wav', '-vf', 'ass=captions.ass',
         '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p',
         '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', '-shortest', final.name], cwd=OUT)

    # 6) chapters + thumbnail
    names = {'hook': 'The problem', 'title': 'Meet TrialTrap', 'setup': 'Setup: bring your own key',
             'gym': 'Live demo: a gym signup', 'how': 'Schema validation and retry', 'retry': 'Retry, proven live',
             'inject': 'Prompt injection', 'results': 'Results: 3 models, 10 pages', 'outro': 'Recap'}
    seen, chapters = set(), []
    for p, st in zip(plan, starts):
        label = names[p['id']]
        if label in seen:
            continue
        seen.add(label)
        m, s = divmod(int(st), 60)
        chapters.append(f'{m}:{s:02d} {label}')
    (OUT / 'chapters.txt').write_text('\n'.join(chapters) + '\n', encoding='utf8')
    print('\n'.join(chapters))
    print(f'\nDone: {final}  ({total:.1f}s)')


if __name__ == '__main__':
    main()
