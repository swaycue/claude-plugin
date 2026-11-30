import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";

const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";
export const VOICE = "af_heart";
let model;

export async function kokoroSynth(text, out) {
  const { KokoroTTS } = await import("kokoro-js");
  model ??= KokoroTTS.from_pretrained(MODEL, { dtype: "q8", device: "cpu" }).catch(error => { model = undefined; throw error; });
  const audio = await (await model).generate(text, { voice: VOICE });
  await audio.save(out);
}

/** Voice each distinct line once, so a revision only re-voices what changed. */
export function cachedNarrator(cacheDir, synth = kokoroSynth) {
  return async (text, out) => {
    await mkdir(cacheDir, { recursive: true });
    const key = createHash("sha256").update(JSON.stringify([MODEL, VOICE, text])).digest("hex");
    const cached = join(cacheDir, `${key}.wav`);
    if (!existsSync(cached)) {
      const partial = join(cacheDir, `${key}.partial.wav`);
      try {
        await synth(text, partial);
        await rename(partial, cached);
      } catch (error) {
        if (/fetch failed/i.test(error.message)) {
          throw new Error(`Cannot reach huggingface.co to download the voice model: ${error.cause?.code || error.message}`, { cause: error });
        }
        throw error;
      } finally { await rm(partial, { force: true }); }
    }
    await copyFile(cached, out);
  };
}
