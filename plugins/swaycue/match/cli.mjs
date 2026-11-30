#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compareMeasures } from "./compare.mjs";
import { measureVideo } from "./measure.mjs";
import { buildSheet } from "./sheet.mjs";

function flags(argv) {
  const positional = [];
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) opts[argv[i].slice(2)] = argv[++i];
    else positional.push(argv[i]);
  }
  return { positional, opts };
}

const writeJson = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");

async function loadReference(file) {
  if (file.toLowerCase().endsWith(".json")) {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    if (data == null || typeof data !== "object") throw new Error("not a measurement");
    return data && typeof data.measure === "object" && data.measure ? data.measure : data;
  }
  return measureVideo(file);
}

export async function main(argv, log = console.log) {
  const [cmd, ...rest] = argv;
  const { positional, opts } = flags(rest);
  if (cmd === "measure") {
    if (!positional[0]) throw new Error("usage: measure <video> [--json out.json]");
    const m = await measureVideo(positional[0]);
    if (opts.json) writeJson(opts.json, m);
    log(JSON.stringify(m, null, 2));
    return 0;
  }
  if (cmd === "compare") {
    const usage = "usage: compare <ref.json|ref.mp4> <out.mp4> [--min s] [--max s] [--json result.json]";
    if (positional.length < 2) throw new Error(usage);
    const range = {};
    for (const [flag, key] of [["min", "lengthSecondsMin"], ["max", "lengthSecondsMax"]]) {
      if (!(flag in opts)) continue;
      const v = opts[flag];
      if (v === undefined || v.startsWith("--") || v.trim() === "" || !Number.isFinite(Number(v))) throw new Error(`--${flag} needs a number of seconds\n${usage}`);
      range[key] = Number(v);
    }
    if ("json" in opts && (opts.json === undefined || opts.json.startsWith("--"))) throw new Error(`--json needs a file path\n${usage}`);
    const out = await measureVideo(positional[1]);
    let ref = {};
    try {
      ref = await loadReference(positional[0]);
    } catch (err) {
      const reason = String(err.message ?? err).split("\n")[0];
      log(`reference unavailable: partial check (${reason})`);
    }
    const result = compareMeasures(ref, out, range);
    if (opts.json) writeJson(opts.json, result);
    for (const c of result.checks) log(`${c.status.toUpperCase().padEnd(12)} ${c.area}/${c.key} ref=${c.ref ?? "-"} out=${c.out ?? "-"}${c.hint ? "  " + c.hint : ""}`);
    log(result.pass ? (result.partial ? "PASS (partial: some checks not measured)" : "PASS") : "FAIL");
    return result.pass ? 0 : 1;
  }
  if (cmd === "sheet") {
    const [ref, out, times, dest] = positional;
    // Times are the reference's (the brief's frame timestamps). With a reference, each is mapped onto the render by its
    // share of duration (t_out = t_ref x out_duration / ref_duration); with "-" they are used on the render as given.
    if (!ref || !out || !times || !dest) throw new Error("usage: sheet <ref.mp4|-> <out.mp4> <t1,t2,...> <dest.jpg>  (times are reference times, mapped onto the render by share of duration; with - they are render times)");
    const list = times.split(",").map(Number);
    if (list.some(n => !Number.isFinite(n))) throw new Error(`bad times: ${times}`);
    log(await buildSheet({ ref: ref === "-" ? null : ref, out, times: list, dest }));
    return 0;
  }
  throw new Error("usage: cli.mjs measure|compare|sheet ...");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, err => { console.error(err.message); process.exitCode = 2; });
}
