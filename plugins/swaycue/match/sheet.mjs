import { execFile } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import { promisify } from "node:util";
import { probeDuration } from "./measure.mjs";

const ffmpegStatic = createRequire(import.meta.url)("ffmpeg-static");
const exec = promisify(execFile);
const FONTS = [
  "/System/Library/Fonts/Helvetica.ttc",
  "/Library/Fonts/Arial.ttf",
  "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  "/usr/share/fonts/dejavu/DejaVuSans.ttf",
  "/usr/share/fonts/TTF/DejaVuSans.ttf",
  "C:/Windows/Fonts/arial.ttf",
];
const FRAME_WIDTH = 360;
const FRAME_HEIGHT = 640;

const stamp = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;

/**
 * Writes a JPEG with one row per time: reference frame then output frame, each labelled with its own timestamp.
 * `times` are reference times; with a reference, each is mapped onto the render by its share of duration
 * (t_out = t_ref x out_duration / ref_duration, kept 0.1 s inside the render's end). ref null shows the output only,
 * at the times as given. Throws when ffmpeg writes no sheet (for example a time past the render's end).
 */
export async function buildSheet({ ref, out, times, dest, ffmpeg = ffmpegStatic, ffprobe = "ffprobe" }) {
  if (!times?.length) throw new Error("sheet needs at least one time");
  const font = FONTS.find(p => fs.existsSync(p));
  const sources = ref ? [ref, out] : [out];
  let scale = null;
  let outEnd = Infinity;
  if (ref) {
    const [refDur, outDur] = await Promise.all([probeDuration(ref, ffprobe), probeDuration(out, ffprobe)]);
    scale = outDur / refDur;
    outEnd = Math.max(0, outDur - 0.1);
  }
  const at = (t, c) => (ref && c === 1 ? Math.min(t * scale, outEnd) : t);
  const args = ["-v", "error", "-y"];
  const parts = [];
  const rows = [];
  times.forEach((t, r) => {
    const cells = sources.map((src, c) => {
      const idx = args.filter(a => a === "-i").length;
      const time = at(t, c);
      args.push("-ss", String(Number(time.toFixed(3))), "-i", src);
      const label = `r${r}c${c}`;
      const text = font ? `,drawtext=fontfile='${font}':text='${stamp(time).replace(":", "\\:")}${ref ? (c === 0 ? " ref" : " out") : ""}':x=10:y=10:fontsize=28:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=6` : "";
      parts.push(`[${idx}:v]scale=${FRAME_WIDTH}:${FRAME_HEIGHT}:force_original_aspect_ratio=decrease,pad=${FRAME_WIDTH}:${FRAME_HEIGHT}:(ow-iw)/2:(oh-ih)/2${text}[${label}]`);
      return `[${label}]`;
    });
    rows.push(cells.length > 1 ? (parts.push(`${cells.join("")}hstack=inputs=${cells.length}[row${r}]`), `[row${r}]`) : cells[0]);
  });
  parts.push(rows.length > 1 ? `${rows.join("")}vstack=inputs=${rows.length}[sheet]` : `${rows[0]}null[sheet]`);
  args.push("-filter_complex", parts.join(";"), "-map", "[sheet]", "-frames:v", "1", "-q:v", "3", dest);
  fs.rmSync(dest, { force: true });
  await exec(ffmpeg, args, { maxBuffer: 64 * 1024 * 1024 });
  if (!fs.existsSync(dest) || fs.statSync(dest).size === 0) {
    fs.rmSync(dest, { force: true });
    throw new Error(`ffmpeg wrote no sheet: a time may be past the end of a video (times ${times.join(", ")})`);
  }
  return dest;
}
