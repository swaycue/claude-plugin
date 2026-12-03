# Licences

Checked 29 November 2026 from package metadata and the model cards. The plugin ships source only; packages, binaries and the voice model are downloaded on the user's computer.

| Component | Licence |
|---|---|
| Kokoro-82M voice model (`onnx-community/Kokoro-82M-v1.0-ONNX`, base `hexgrad/Kokoro-82M`) | Apache-2.0 |
| kokoro-js and its voice files | Apache-2.0 |
| phonemizer (wraps eSpeak NG, which is GPL-3.0) | package says Apache-2.0 |
| @huggingface/transformers, Playwright | Apache-2.0 |
| onnxruntime-node | MIT |
| ffmpeg-static (ffmpeg binary) | GPL-3.0-or-later |
| Inter font (@fontsource/inter) | OFL-1.1 |
| Agent Reach guidance adapted in `skills/research-profile/agent-reach.md` (https://github.com/Panniantong/Agent-Reach) | MIT, Copyright (c) 2025 Agent Eyes (notice in that file) |
| Reference matching code adapted in `match/` from reanimate (https://github.com/niazmorshed2007/reanimate, local copy `~/tools/reanimate`) | MIT, Copyright (c) 2026 Niaz Morshed (notice below) |
| Edit and transcription code adapted in `edit/` from video-use (https://github.com/browser-use/video-use) | MIT, Copyright (c) 2026 Browser Use (notice below) |
| From instagram-agent-skill (https://github.com/Jakeschincariol/instagram-agent-skill): hook formulas (`skills/hooks/hooks.json`) and slop lexicon (`skills/humanize/slop.json`), copied; `skills/hooks/hookscore.mjs`, `skills/hooks/beats.mjs`, `skills/humanize/humanize.mjs`, `skills/humanize/detect.mjs` and `skills/research-profile/swipe.mjs`, ported from its Python; `skills/review-results/audit.mjs`, written from its ig-audit method | MIT, Copyright (c) 2026 Jake Schincariol (notice below) |
| Scene, shapes and sample text | original to this repository |

lemo-opuscar is not included. `make-video` installs it on the user's computer from its own repository, under its own licence (code MIT; docs CC BY-NC 4.0 with a permission to make your own films).

Open before any product release: legal review of the GPL components if they are ever bundled, and the `npm audit` high findings in `sharp` (reached through kokoro-js; this renderer passes it no images).

## MIT notice

Applies to the code adapted from reanimate, video-use and instagram-agent-skill.

Copyright (c) 2026 Niaz Morshed
Copyright (c) 2026 Browser Use
Copyright (c) 2026 Jake Schincariol

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
