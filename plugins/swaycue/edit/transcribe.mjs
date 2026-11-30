// Adapted from video-use (MIT, Copyright (c) 2026 Browser Use)
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

function onPath(name) {
  try {
    return execFileSync("which", [name], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
  } catch { return null; }
}

/** Finds a local transcriber on PATH. Never uses a hosted service or API key. */
export function findTranscriber() {
  // faster-whisper has no CLI of its own; whisper-ctranslate2 is its whisper-compatible one.
  const fast = onPath("whisper-ctranslate2");
  if (fast) return { kind: "faster-whisper", command: "whisper-ctranslate2" };
  const plain = onPath("whisper");
  return plain ? { kind: "whisper", command: "whisper" } : null;
}

/** Flattens whisper `segments[].words[]` into `{ text, start, end }`. */
export function parseWhisperJson(json) {
  const words = [];
  for (const seg of json.segments ?? []) {
    for (const w of seg.words ?? []) {
      const text = String(w.word ?? "").trim();
      if (text) words.push({ text, start: Number(w.start), end: Number(w.end) });
    }
  }
  return { words };
}

/** Transcribes a clip locally with word timestamps. */
export async function transcribe(clip, outDir, transcriber = findTranscriber()) {
  if (!transcriber) throw new Error("No local transcription tool: install faster-whisper or whisper");
  fs.mkdirSync(outDir, { recursive: true });
  const args = [clip, "--word_timestamps", "True", "--output_format", "json", "--output_dir", outDir];
  await exec(transcriber.command, args, { maxBuffer: 64 * 1024 * 1024 });
  const file = path.join(outDir, `${path.parse(clip).name}.json`);
  return parseWhisperJson(JSON.parse(fs.readFileSync(file, "utf8")));
}
