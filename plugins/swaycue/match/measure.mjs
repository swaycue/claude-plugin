import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { promisify } from "node:util";

const ffmpegStatic = createRequire(import.meta.url)("ffmpeg-static");
const exec = promisify(execFile);
const BIG = 256 * 1024 * 1024;
const SCENE_CUT = 0.3;

const mean = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
/** Mean of 0..255 values scaled to 0..1; null when there is nothing to average. */
export function meanUnit(xs) {
  const m = mean(xs);
  return m === null ? null : m / 255;
}
const round = (n, d = 4) => (n === null || !Number.isFinite(n) ? null : Number(n.toFixed(d)));

function quantile(sorted, q) {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** Shot statistics from cut timestamps (seconds) and total duration. */
export function shotStats(cutTimes, duration) {
  const edges = [0, ...cutTimes.filter(t => t > 0 && t < duration).sort((a, b) => a - b), duration];
  const lengths = edges.slice(1).map((t, i) => t - edges[i]).sort((a, b) => a - b);
  return {
    shotCount: lengths.length,
    shotsPer10s: (lengths.length / duration) * 10,
    medianShotSeconds: quantile(lengths, 0.5),
    shotSecondsIqr: quantile(lengths, 0.75) - quantile(lengths, 0.25),
  };
}

async function run(bin, args, encoding = "utf8") {
  const { stdout, stderr } = await exec(bin, args, { encoding, maxBuffer: BIG });
  return { stdout, stderr };
}

/** Install steps for ffprobe, which is not bundled (it comes with ffmpeg). */
export const FFPROBE_INSTALL = "install ffmpeg, which includes ffprobe (macOS: brew install ffmpeg; Debian/Ubuntu: sudo apt-get install ffmpeg)";

/** Runs ffprobe; a missing binary gives a clear "ffprobe not found" error. */
export async function runProbe(ffprobe, args) {
  try {
    return await run(ffprobe, args);
  } catch (err) {
    if (err.code === "ENOENT") throw new Error(`ffprobe not found (${ffprobe}): ${FFPROBE_INSTALL}`);
    throw err;
  }
}

/** Duration in seconds of a video, from ffprobe. */
export async function probeDuration(path, ffprobe = "ffprobe") {
  const { stdout } = await runProbe(ffprobe, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path]);
  const d = Number(stdout.trim());
  if (!Number.isFinite(d) || d <= 0) throw new Error(`could not read the duration of ${path}`);
  return d;
}

async function probe(path, ffprobe) {
  const { stdout } = await runProbe(ffprobe, ["-v", "error", "-show_streams", "-show_format", "-of", "json", path]);
  const info = JSON.parse(stdout);
  const video = info.streams.find(s => s.codec_type === "video");
  if (!video) throw new Error("no video stream");
  const [num, den] = String(video.r_frame_rate).split("/").map(Number);
  const duration = Number(info.format.duration ?? video.duration);
  const bitrate = Number(info.format.bit_rate);
  return {
    width: video.width,
    height: video.height,
    fps: den ? num / den : num,
    durationSeconds: duration,
    bitrateKbps: Number.isFinite(bitrate) ? bitrate / 1000 : null,
    hasAudio: info.streams.some(s => s.codec_type === "audio"),
  };
}

async function loudness(path, ffmpeg) {
  const { stderr } = await run(ffmpeg, ["-nostats", "-i", path, "-vn", "-af", "ebur128", "-f", "null", "-"]);
  const summary = stderr.split("Summary:")[1] ?? "";
  const hit = summary.match(/I:\s+(-?[\d.]+)\s+LUFS/);
  const lufs = hit ? Number(hit[1]) : NaN;
  return Number.isFinite(lufs) && lufs > -70 ? lufs : null;
}

async function scenes(path, ffmpeg) {
  const { stdout } = await run(ffmpeg, ["-v", "error", "-i", path, "-an", "-vf",
    "select='gte(scene,0)',metadata=print:key=lavfi.scene_score:file=-", "-f", "null", "-"]);
  const cuts = [];
  const scores = [];
  let t = null;
  for (const line of stdout.split("\n")) {
    const time = line.match(/pts_time:([\d.]+)/);
    if (time) t = Number(time[1]);
    const score = line.match(/lavfi\.scene_score=([\d.]+)/);
    if (score) {
      const s = Number(score[1]);
      scores.push(s);
      if (s > SCENE_CUT && t !== null) cuts.push(t);
    }
  }
  return { cuts, motionEnergy: mean(scores) };
}

function readStats(stdout, key) {
  return [...stdout.matchAll(new RegExp(`lavfi\\.signalstats\\.${key}=([\\d.]+)`, "g"))].map(m => Number(m[1]));
}

async function sampled(path, ffmpeg, rate, chain) {
  return run(ffmpeg, ["-v", "error", "-i", path, "-an", "-vf", `fps=${rate},${chain},metadata=print:file=-`, "-f", "null", "-"]);
}

/**
 * Palette: 24 numbers, 8 bins for R, then 8 for G, then 8 for B (bin = floor(value / 32)).
 * Each channel's histogram is taken over every pixel of every 32x32 sampled frame, and the 24 together sum to 1.
 */
async function palette(path, ffmpeg, rate) {
  const { stdout } = await run(ffmpeg, ["-v", "error", "-i", path, "-an", "-vf", `fps=${rate},scale=32:32:flags=area,format=rgb24`,
    "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], "buffer");
  const bins = new Array(24).fill(0);
  for (let i = 0; i + 2 < stdout.length; i += 3) {
    bins[stdout[i] >> 5]++;
    bins[8 + (stdout[i + 1] >> 5)]++;
    bins[16 + (stdout[i + 2] >> 5)]++;
  }
  const total = bins.reduce((a, b) => a + b, 0);
  return total ? bins.map(b => b / total) : null;
}

/** Measures one video for the reference match check. Fields that cannot be read are null. */
export async function measureVideo(path, { ffmpeg = ffmpegStatic, ffprobe = "ffprobe", samples = 16 } = {}) {
  const info = await probe(path, ffprobe);
  const rate = (samples / info.durationSeconds).toFixed(6);
  const [lufs, scene, luma, edges, pal] = await Promise.all([
    info.hasAudio ? loudness(path, ffmpeg) : null,
    scenes(path, ffmpeg),
    sampled(path, ffmpeg, rate, "signalstats"),
    sampled(path, ffmpeg, rate, "edgedetect,signalstats"),
    palette(path, ffmpeg, rate),
  ]);
  const yavg = readStats(luma.stdout, "YAVG");
  const ylow = readStats(luma.stdout, "YLOW");
  const yhigh = readStats(luma.stdout, "YHIGH");
  const edgeAvg = readStats(edges.stdout, "YAVG");
  const cutStats = shotStats(scene.cuts, info.durationSeconds);
  return {
    width: info.width,
    height: info.height,
    fps: round(info.fps, 3),
    durationSeconds: round(info.durationSeconds, 3),
    bitrateKbps: round(info.bitrateKbps, 1),
    loudnessLufs: round(lufs, 1),
    shotCount: cutStats.shotCount,
    shotsPer10s: round(cutStats.shotsPer10s),
    medianShotSeconds: round(cutStats.medianShotSeconds),
    shotSecondsIqr: round(cutStats.shotSecondsIqr),
    motionEnergy: round(scene.motionEnergy, 5),
    brightness: round(meanUnit(yavg), 5),
    contrast: round(meanUnit(yhigh.map((h, i) => h - ylow[i])), 5),
    busyness: round(meanUnit(edgeAvg), 5),
    palette: pal,
  };
}
