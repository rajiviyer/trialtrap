# Showcase video

Everything is generated: the narration (Piper TTS), the music (original, GeneralUser GS SoundFont), the
motion graphics (animated HTML) and the screen recordings of the **real extension** making **real model calls**.

| Step | Command | Output |
|---|---|---|
| Voice | `python showcase/voice.py <en_US-ryan-high.onnx>` | `build/voice/*.wav`, `timings.json` |
| Film | `npm run build` then `node --env-file=.env showcase/record.mjs [scene ...]` | `build/rec/<scene>/*.jpg`, `scenes.json` |
| Edit | `python showcase/edit.py <GeneralUser-GS.sf2>` | `build/out/trialtrap-showcase.mp4`, `.srt`, `chapters.txt` |

- `narration.json` is the script. Each scene is a list of beats. The recorder performs each beat's action, then holds for that beat's voice.
- The demo pages in `site/` are fictional brands. The recorder docks the extension's own `panel.html` into the page, because Playwright can't open Chrome's side panel. The panel code, model calls and validation are the same as in the shipped extension.
- The video shows only Claude Haiku and GPT-5.4 mini. Its copy of the panel hides the Google key field and the Gemini options; the extension itself still supports Gemini.
- Long waits for a model are fast-forwarded, and short streams are slowed down. Both are labeled on screen and recorded as time warps in `scenes.json`.
- The retry scene uses a demo mode that exists only in the showcase build (`TRIALTRAP_DEMO=1`; the normal `dist/` build doesn't contain it). The recorder turns it on with `demoTamper` in storage. It swaps the first reply for one with an invented quote, so validation and the real retry can be shown.
- Requirements: Node with Playwright's Chromium, Python with numpy, Pillow, `piper-tts` and `tinysoundfont`, and ffmpeg with libass.
