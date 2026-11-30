import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { findTranscriber as defaultFindTranscriber } from "../edit/transcribe.mjs";

export function defaultTargets(env = process.env) {
  const targets = [
    { name: "npm registry", url: "https://registry.npmjs.org/" },
    { name: "browser download", url: "https://cdn.playwright.dev/" },
    { name: "ffmpeg download", url: "https://github.com/eugeneware/ffmpeg-static/releases" },
    { name: "voice model", url: "https://huggingface.co/" },
    { name: "lemo-opuscar library", url: "https://github.com/lemomo-ai/lemo-opuscar" },
  ];
  if (env.SWAYCUE_URL) targets.push({ name: "SwayCue connector", url: env.SWAYCUE_URL });
  return targets;
}

function onPath(command, versionFlag = "-version") {
  try { execFileSync(command, [versionFlag], { stdio: "ignore" }); return true; } catch { return false; }
}

export async function probe(targets, fetchImpl = fetch, { onPath: check = onPath, findTranscriber = defaultFindTranscriber } = {}) {
  const hosts = await Promise.all(targets.map(async ({ name, url }) => {
    const { host } = new URL(url);
    try {
      await fetchImpl(url, { signal: AbortSignal.timeout(10_000), redirect: "manual" });
      return { name, host, ok: true, error: null };
    } catch (error) {
      return { name, host, ok: false, error: `Cannot reach ${host}: ${error.cause?.code || error.message}` };
    }
  }));
  const transcriber = findTranscriber();
  return {
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    ffmpegOnPath: check("ffmpeg"),
    tools: {
      ffprobe: check("ffprobe", "-version"),
      git: check("git", "--version"),
      python3: check("python3", "--version"),
      transcriber: transcriber?.kind ?? null,
    },
    hosts,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  console.log(JSON.stringify(await probe(defaultTargets()), null, 2));
}
