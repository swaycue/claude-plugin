import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { cachedNarrator } from "./narrate.mjs";
import { render } from "./render.mjs";

const [specPath, outDir] = process.argv.slice(2);
if (!specPath || !outDir) {
  console.error("Usage: node cli.mjs <spec.json> <outDir>");
  process.exit(2);
}
try {
  const report = await render(await readFile(specPath, "utf8"), outDir, { narrate: cachedNarrator(join(outDir, "audio-cache")) });
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error(`Render failed: ${error.message}`);
  process.exit(1);
}
