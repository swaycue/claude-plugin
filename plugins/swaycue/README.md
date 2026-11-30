# SwayCue

Early local version of the SwayCue plugin. It connects Claude Code to your SwayCue workspaces so Claude can plan and script Reels, render the video on your computer, and prepare posts, DM rules, guides and comment replies. After installing, run `/mcp`, choose `swaycue` and sign in.

This folder's `.mcp.json` points at the local app (`localhost:3001`) for development. Users install the built copy instead: `npm run plugin:marketplace` writes `dist/claude-plugin/`, the contents of the public marketplace repo, with the hosted connector address (`--connector-url` and `--repo owner/name` override it). Users then install with `/plugin install swaycue --marketplace <owner>/<repo>`.

## How approval works

Claude prepares an item and shows you exactly what it is in the chat. To make it happen Claude calls the `swaycue_release` tool, and **Claude Code asks you to allow that call. Your answer there is the approval.** If you say no, Claude cancels it (`swaycue_cancel_prepared`). Nothing on the SwayCue website approves or rejects anything: it shows what Claude prepared ("Waiting for you in Claude"), what happened to it, and a short "Claude" line on the Dashboard with what Claude is doing now.

### The gate is on your computer, not on SwayCue

SwayCue cannot see whether you clicked Allow. That question is asked by Claude Code. Be clear about what that means:

- **Auto-accept and bypass-permissions modes remove the gate.** If you use either, or you add an allow rule for `mcp__swaycue__swaycue_release` (or allow every `swaycue` tool), Claude can release whatever it prepared without asking you. Keep the default permission mode while using SwayCue, and read each question before you allow it.
- This plugin ships **no allow rule** for the release tools and never will; do not add one.
- The server still refuses to release an item that is expired, already decided, changed since it was prepared, in another workspace, or whose summary does not match, and only a workspace owner or admin can release or cancel.
- Anyone who can get Claude to call the tool with your session can release what is prepared. Keep Claude Code sessions and the sign-in on a computer you trust.

Read the summary in the permission question: it names the exact item (account, time, start of the caption, DM keyword).

## Skills

Start with `start`. Others: `setup-brand`, `save-reference`, `plan-ideas`, `write-script`, `make-video`, `release`, `reply-comments`, `dm-rules`, `guides`, `review-results`, plus two for turning reference Reels into a shoot:

- `analyse-reference` studies reference Reels on your computer (ffmpeg and a transcription tool if you have them; it says what is missing) and saves a format brief per reference. Frames stay on your computer; only timestamps and captions are saved. Gated or unavailable links are skipped, never bypassed.
- `shot-guide` turns approved scripts into a what-to-film guide and builds a printable, phone-friendly HTML page on your computer (`node renderer/guide-cli.mjs guide.json guide.html`).

The first time Claude uses each SwayCue tool, Claude Code asks you to allow it. For the read-only tools you can choose "always allow". Do not do that for `swaycue_release`.

## Research tools (optional)

`analyse-reference` and `save-reference` work better with these on your computer. All are optional: each skill checks what is installed, says what is missing and falls back (for example, analysing from the caption and what you paste).

- `agent-reach` and `opencli` (with its Chrome extension) read public reference pages and profiles.
- `yt-dlp` downloads a reference Reel to analyse locally. It is deleted afterwards unless you ask to keep it.
- `ffmpeg` and `ffprobe` measure the video and make the frame contact sheet.
- `whisper` transcribes the audio.

Nothing from other creators' videos, audio or frames is stored by SwayCue: only text notes, timestamps and captions.
