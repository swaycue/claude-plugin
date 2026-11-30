// Adapted from video-use (MIT, Copyright (c) 2026 Browser Use)
import { execFile } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const ffmpegStatic = createRequire(import.meta.url)("ffmpeg-static");
const exec = promisify(execFile);
const FADE = 0.03;
// x264 ABR undershoots on flat footage (about 0.1 Mbps), so constant 6M with filler keeps renders above the match check's 3500 kbps floor.
const VIDEO_ENCODE = ["-c:v", "libx264", "-preset", "fast", "-b:v", "6M", "-minrate", "6M", "-maxrate", "6M", "-bufsize", "12M", "-x264-params", "nal-hrd=cbr", "-pix_fmt", "yuv420p"];
// -ac 2: mono clips and the stereo silence given to silent clips must share a layout for the concat copy.
const AUDIO_ENCODE = ["-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "192k"];
const STILL_IMAGE = /\.(png|jpe?g|webp)$/i;
const FFPROBE_INSTALL = "install ffmpeg, which includes ffprobe (macOS: brew install ffmpeg; Debian/Ubuntu: sudo apt-get install ffmpeg)";

const t3 = n => Number(n).toFixed(3);

async function ff(ffmpeg, args) {
  try {
    await exec(ffmpeg, ["-v", "error", "-y", ...args], { maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    throw new Error(`ffmpeg failed: ${e.stderr || e.message}`);
  }
}

/** True when the clip has an audio stream. A missing or failing ffprobe throws: guessing would break the concat. */
async function hasAudio(file, ffprobe) {
  let stdout;
  try {
    ({ stdout } = await exec(ffprobe, ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", file]));
  } catch (e) {
    if (e.code === "ENOENT") throw new Error(`ffprobe not found (${ffprobe}): ${FFPROBE_INSTALL}`);
    throw new Error(`ffprobe could not read ${file}: ${String(e.stderr || e.message).trim()}`);
  }
  return stdout.trim().length > 0;
}

async function extract(ffmpeg, ffprobe, seg, edl, out) {
  const dur = seg.end - seg.start;
  const vf = [`scale=${edl.width}:${edl.height}:force_original_aspect_ratio=increase`, `crop=${edl.width}:${edl.height}`,
    `fps=${edl.fps}`, ...(edl.grade ? [edl.grade] : []), "setsar=1"].join(",");
  const af = `afade=t=in:st=0:d=${FADE},afade=t=out:st=${t3(Math.max(0, dur - FADE))}:d=${FADE}`;
  const silent = !(await hasAudio(seg.clip, ffprobe));
  const src = ["-ss", t3(seg.start), "-t", t3(dur), "-i", seg.clip];
  if (silent) src.push("-f", "lavfi", "-t", t3(dur), "-i", "anullsrc=r=48000:cl=stereo", "-map", "0:v:0", "-map", "1:a:0");
  return ff(ffmpeg, [...src, "-vf", vf, "-af", af, ...VIDEO_ENCODE, ...AUDIO_ENCODE, out]);
}


/**
 * Renders an edit decision list to a 1080x1920 H.264/AAC MP4 and returns `out`.
 * Overlays are full-frame images with alpha (PNG, shown for their whole window) or videos (MOV qtrle or ProRes 4444).
 * `loudnessLufs`, when set, normalises the final mix to that integrated loudness (loudnorm, true peak -1 dB).
 */
export async function renderEdit(edl, out, { ffmpeg = ffmpegStatic, ffprobe = "ffprobe" } = {}) {
  if (!edl.segments?.length) throw new Error("renderEdit needs at least one segment");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "swaycue-edit-"));
  try {
    const parts = [];
    for (const [i, seg] of edl.segments.entries()) {
      const p = path.join(tmp, `seg-${i}.mp4`);
      await extract(ffmpeg, ffprobe, seg, edl, p);
      parts.push(p);
    }
    const list = path.join(tmp, "list.txt");
    fs.writeFileSync(list, parts.map(p => `file '${p.replace(/'/g, "'\\''")}'`).join("\n"));
    const overlays = edl.overlays ?? [];
    const loud = Number.isFinite(edl.loudnessLufs) ? edl.loudnessLufs : null;
    const finish = overlays.length || edl.subtitles || loud !== null;
    const base = finish ? path.join(tmp, "base.mp4") : out;
    await ff(ffmpeg, ["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", base]);
    if (!finish) return out;

    // A still image is one frame: loop it for the overlay's window so it stays on screen.
    const inputs = ["-i", base, ...overlays.flatMap(o => STILL_IMAGE.test(o.file)
      ? ["-loop", "1", "-framerate", String(edl.fps), "-t", t3(o.end - o.start), "-i", o.file]
      : ["-i", o.file])];
    const chain = [];
    let current = "[0:v]";
    overlays.forEach((o, i) => {
      const idx = i + 1;
      chain.push(`[${idx}:v]setpts=PTS-STARTPTS+${t3(o.start)}/TB[o${idx}]`);
      chain.push(`${current}[o${idx}]overlay=enable='between(t,${t3(o.start)},${t3(o.end)})':eof_action=pass[v${idx}]`);
      current = `[v${idx}]`;
    });
    if (edl.subtitles) {
      // Burn a copy under a safe name: quotes and spaces in the original path cannot be escaped reliably inside a filtergraph.
      const subs = path.join(tmp, `subs${path.extname(edl.subtitles).toLowerCase() === ".ass" ? ".ass" : ".srt"}`);
      fs.copyFileSync(edl.subtitles, subs);
      chain.push(`${current}subtitles='${subs.replace(/\\/g, "/").replace(/:/g, "\\:")}'[outv]`);
    }
    else if (overlays.length) chain.push(`${current}null[outv]`);
    const audio = loud === null ? ["-map", "0:a?", "-c:a", "copy"] : ["-map", "0:a?", "-af", `loudnorm=I=${loud}:TP=-1:LRA=11`, ...AUDIO_ENCODE];
    // Loudness only: the video is already encoded, so copy it.
    const video = chain.length ? ["-filter_complex", chain.join(";"), "-map", "[outv]", ...VIDEO_ENCODE] : ["-map", "0:v", "-c:v", "copy"];
    await ff(ffmpeg, [...inputs, ...video, ...audio, out]);
    return out;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
