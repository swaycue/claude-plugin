import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { chromium } from "playwright";
import { parseSpec } from "./spec.mjs";

const require = createRequire(import.meta.url);
const exec = promisify(execFile);
const ffmpegPath = require("ffmpeg-static");
const FPS = 30;
const RATE = 48000;
const BYTES_PER_SAMPLE_FRAME = 4; // 16 bit stereo

async function fontCss() {
  const ranges = { latin: "U+0000-00FF,U+2000-206F,U+20AC,U+2122", "latin-ext": "U+0100-024F,U+1E00-1EFF" };
  const faces = [];
  for (const [subset, range] of Object.entries(ranges)) {
    for (const weight of [600, 800]) {
      const file = require.resolve(`@fontsource/inter/files/inter-${subset}-${weight}-normal.woff2`);
      const data = (await readFile(file)).toString("base64");
      faces.push(`@font-face{font-family:Inter;font-weight:${weight};unicode-range:${range};src:url(data:font/woff2;base64,${data}) format("woff2")}`);
    }
  }
  return faces.join("");
}

async function openScene() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
    await page.setContent(await readFile(new URL("./scene.html", import.meta.url), "utf8"));
    await page.addStyleTag({ content: await fontCss() });
    await page.evaluate(() => Promise.all([document.fonts.load("600 40px Inter"), document.fonts.load("800 40px Inter")]));
    return { browser, page };
  } catch (error) { await browser.close(); throw error; }
}

/** Voice each beat and the CTA, padding every clip to a whole number of frames. */
async function soundtrack(spec, scratch, narrate) {
  const lines = [...spec.beats.map(beat => beat.line), spec.cta];
  const clips = [], timings = [];
  let frames = 0;
  for (const [i, line] of lines.entries()) {
    const raw = join(scratch, `raw-${i}.wav`), pcm = join(scratch, `pcm-${i}.s16`), clip = join(scratch, `clip-${i}.wav`);
    await narrate(line, raw);
    // Raw PCM length gives the duration, so no separate probing binary is needed.
    await exec(ffmpegPath, ["-v", "error", "-y", "-i", raw, "-f", "s16le", "-ar", String(RATE), "-ac", "2", pcm]);
    const count = Math.ceil(((await stat(pcm)).size / (RATE * BYTES_PER_SAMPLE_FRAME)) * FPS);
    await exec(ffmpegPath, ["-v", "error", "-y", "-i", raw, "-af", "apad", "-t", String(count / FPS), "-ar", String(RATE), "-ac", "2", clip]);
    timings.push({ start: frames / FPS, end: (frames + count) / FPS });
    frames += count;
    clips.push(clip);
  }
  const audio = join(scratch, "audio.wav");
  await exec(ffmpegPath, ["-v", "error", "-y", ...clips.flatMap(c => ["-i", c]),
    "-filter_complex", `concat=n=${clips.length}:v=0:a=1`, audio]);
  return { audio, timings, frames };
}

async function encode(page, audio, frames, target) {
  const ffmpeg = spawn(ffmpegPath, ["-v", "error", "-y", "-f", "image2pipe", "-framerate", String(FPS), "-i", "pipe:0",
    "-i", audio, "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-r", String(FPS),
    "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-shortest", "-f", "mp4", target], { stdio: ["pipe", "ignore", "pipe"] });
  let errors = "";
  ffmpeg.stderr.on("data", chunk => { errors += chunk; });
  ffmpeg.stdin.on("error", () => {});
  const closed = once(ffmpeg, "close");
  try {
    for (let frame = 0; frame < frames; frame++) {
      await page.evaluate(t => window.seek(t), frame / FPS);
      if (!ffmpeg.stdin.write(await page.screenshot({ type: "jpeg", quality: 90 }))) {
        await Promise.race([once(ffmpeg.stdin, "drain"), closed]);
      }
      if (ffmpeg.exitCode !== null) break;
    }
  } catch (error) { ffmpeg.kill(); throw error; }
  ffmpeg.stdin.end();
  const [code] = await closed;
  if (code !== 0) throw new Error(`ffmpeg failed: ${errors.slice(-800)}`);
}

export async function render(input, outDir, { narrate }) {
  const spec = parseSpec(input);
  const started = Date.now();
  await mkdir(outDir, { recursive: true });
  const reel = join(outDir, "reel.mp4"), partial = join(outDir, "reel.partial.mp4");
  await Promise.all([reel, partial, join(outDir, "cover.jpg"), join(outDir, "report.json")].map(f => rm(f, { force: true })));
  const scratch = await mkdtemp(join(tmpdir(), "swaycue-render-"));
  let browser;
  try {
    const { audio, timings, frames } = await soundtrack(spec, scratch, narrate);
    const scene = await openScene();
    browser = scene.browser;
    await scene.page.evaluate(([s, t]) => window.load(s, t), [spec, timings]);
    await encode(scene.page, audio, frames, partial);
    await scene.page.evaluate(() => window.cover());
    await scene.page.screenshot({ path: join(outDir, "cover.jpg"), type: "jpeg", quality: 92 });
    await rename(partial, reel);
    const report = { durationSeconds: frames / FPS, renderSeconds: (Date.now() - started) / 1000, frames, beats: timings };
    await writeFile(join(outDir, "report.json"), JSON.stringify(report, null, 2));
    return report;
  } finally {
    await browser?.close();
    await Promise.all([rm(partial, { force: true }), rm(scratch, { recursive: true, force: true })]);
  }
}

/** The widest and lowest extent of any beat or CTA caption. */
export async function captionBox(input) {
  const spec = parseSpec(input);
  const { browser, page } = await openScene();
  try {
    const timings = Array.from({ length: spec.beats.length + 1 }, (_, i) => ({ start: i, end: i + 1 }));
    await page.evaluate(([s, t]) => window.load(s, t), [spec, timings]);
    const box = { left: Infinity, right: 0, bottom: 0, fontFamily: "", fontLoaded: false };
    for (const t of timings) {
      const next = await page.evaluate(at => {
        window.seek(at);
        const el = document.getElementById("caption"), range = document.createRange();
        range.selectNodeContents(el);
        const r = range.getBoundingClientRect();
        return { left: r.left, right: r.right, bottom: r.bottom, fontFamily: getComputedStyle(el).fontFamily,
          fontLoaded: document.fonts.check("800 40px Inter", "Crème") };
      }, t.start + 0.5);
      Object.assign(box, { left: Math.min(box.left, next.left), right: Math.max(box.right, next.right),
        bottom: Math.max(box.bottom, next.bottom), fontFamily: next.fontFamily, fontLoaded: next.fontLoaded });
    }
    return box;
  } finally { await browser.close(); }
}

/** The extent of every beat graphic once it has settled. */
export async function graphicBox(input) {
  const spec = parseSpec(input);
  const { browser, page } = await openScene();
  try {
    const timings = Array.from({ length: spec.beats.length + 1 }, (_, i) => ({ start: i, end: i + 1 }));
    await page.evaluate(([s, t]) => window.load(s, t), [spec, timings]);
    const box = { left: Infinity, top: Infinity, right: 0, bottom: 0 };
    for (const t of timings) {
      const rects = await page.evaluate(at => {
        window.seek(at);
        return [...document.getElementById("graphic").children].map(el => el.getBoundingClientRect().toJSON());
      }, t.start + 0.9);
      for (const r of rects) Object.assign(box, { left: Math.min(box.left, r.left), top: Math.min(box.top, r.top),
        right: Math.max(box.right, r.right), bottom: Math.max(box.bottom, r.bottom) });
    }
    return box;
  } finally { await browser.close(); }
}
