import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { renderGuide } from "./guide.mjs";

const [specPath, outPath] = process.argv.slice(2);
if (!specPath || !outPath) {
  console.error("Usage: node guide-cli.mjs <guide.json> <out.html>  (frame and clip paths resolve next to guide.json)");
  process.exit(2);
}
try {
  const { html, warnings } = await renderGuide(await readFile(specPath, "utf8"), { baseDir: dirname(resolve(specPath)) });
  await writeFile(outPath, html);
  console.log(JSON.stringify({ file: resolve(outPath), bytes: Buffer.byteLength(html), warnings }, null, 2));
} catch (error) {
  console.error(`Guide failed: ${error.message}`);
  process.exit(1);
}
