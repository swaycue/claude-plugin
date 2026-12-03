#!/usr/bin/env node
// Strip the machine fingerprint out of a draft, in three passes: invisible
// characters, typography (em dash to comma, curly quotes to straight) and the
// slop lexicon in slop.json. Structural tells are reported, never rewritten:
// changing a sentence's shape needs judgement.
// Ported from humanize.py in instagram-agent-skill
// (https://github.com/Jakeschincariol/instagram-agent-skill), MIT,
// Copyright (c) 2026 Jake Schincariol. Notice in plugin/LICENSES.md.
//
//   node humanize.mjs draft.txt [--report] [-o clean.txt] [--json] [--lexicon slop.json]
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LEXICON, count, loadLexicon, structures, termRegex } from "./lexicon.mjs";

const URL_RE = /https?:\/\/\S+|www\.\S+|\S+@\S+\.\S+/g;
const SENT_RE = /[^.!?\n]+[.!?]*/g;
const CF = /\p{Cf}/gu;

function cp(spec) {
  if (spec.includes("-")) { const [a, b] = spec.split("-"); return [parseInt(a.slice(2), 16), parseInt(b.slice(2), 16)]; }
  return parseInt(spec.slice(2), 16);
}
const esc = c => `\\u{${c.toString(16)}}`;

function passInvisible(text, lex) {
  const hits = [];
  for (const e of lex.invisible) {
    const c = cp(e.cp);
    const re = new RegExp(Array.isArray(c) ? `[${esc(c[0])}-${esc(c[1])}]` : esc(c), "gu");
    const n = count(re, text);
    if (n) { hits.push({ name: `${e.cp} ${e.name}`, count: n, action: e.action }); text = text.replace(re, e.action === "delete" ? "" : " "); }
  }
  const stray = count(CF, text);
  if (stray) { hits.push({ name: "other invisible format chars", count: stray, action: "delete" }); text = text.replace(CF, ""); }
  return [text, hits];
}

function passTypographic(text, lex) {
  const hits = [];
  for (const e of lex.typographic) {
    const ch = e.from, n = text.split(ch).length - 1;
    if (!n) continue;
    hits.push({ name: `${ch} ${e.name}`, count: n, to: e.to.trim() || "(space)" });
    if (ch === "—") text = text.replace(/\s*—\s*/g, ", ");
    else if (ch === "–") text = text.replace(/\s*–\s*(?=\d)/g, "-").replace(/\s+–\s+/g, ", ").replaceAll("–", "-");
    else text = text.replaceAll(ch, e.to);
  }
  text = text.replace(/,\s*([,.;:!?])/g, "$1").replace(/,\s*\n/g, "\n");
  return [text, hits];
}

function matchCase(src, repl) {
  if (!repl) return repl;
  const upper = src === src.toUpperCase() && src !== src.toLowerCase();
  if (upper && src.length > 1) return repl.toUpperCase();
  if (src[0] !== src[0].toLowerCase()) return repl[0].toUpperCase() + repl.slice(1);
  return repl;
}

function passLexical(text, lex) {
  const hits = [];
  const entries = [...lex.phrases, ...lex.words].sort((a, b) => b.find.length - a.find.length);
  for (const e of entries) {
    const re = termRegex(e.find), n = count(re, text);
    if (!n) continue;
    hits.push({ find: e.find, replace: e.replace || "(deleted)", count: n, family: e.family });
    text = text.replace(re, m => matchCase(m, e.replace));
  }
  // Clean up after deletions: orphaned punctuation reads worse than the slop did.
  text = text.replace(/[ \t]{2,}/g, " ")
    .replace(/^[ \t]*(?:[,.;:]+[ \t]*)+/gm, "")
    .replace(/^[ \t](?=\S)/gm, "")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/,\s*([,.;:!?])/g, "$1")
    .replaceAll("...", "\x00ELL\x00")
    .replace(/\.\s*\.+/g, ".")
    .replace(/([!?])\s*\./g, "$1")
    .replaceAll("\x00ELL\x00", "...")
    .replace(/^[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/,\s*(also|so|still|basically|in the end)\s*,\s*/g, (_, w) => `. ${w[0].toUpperCase()}${w.slice(1)}, `);
  return [text, hits];
}

function scanStructures(text, lex) {
  const flags = structures(text, lex).map(({ name, count, fix }) => ({ name, count, fix }));
  const lens = (text.match(SENT_RE) ?? []).map(s => s.split(/\s+/).filter(Boolean).length).filter(n => n > 2);
  if (lens.length >= 4) {
    const mean = lens.reduce((a, b) => a + b, 0) / lens.length;
    const cv = mean ? Math.sqrt(lens.reduce((a, n) => a + (n - mean) ** 2, 0) / lens.length) / mean : 0;
    if (cv < 0.35) flags.push({ name: `Uniform sentence length (variation ${cv.toFixed(2)})`, count: lens.length, fix: "Break one sentence in half. Let another run long. Machines write even." });
  }
  return flags;
}

/** Deleting an opener leaves the next word lower case; fix it only for writers who capitalise sentences. */
function restoreCapitals(original, text) {
  const starts = [...original.matchAll(/(?:^|[.!?]\s+|\n)\s*([A-Za-z])/g)].map(m => m[1]);
  if (!starts.length || starts.filter(c => c === c.toUpperCase()).length * 2 < starts.length) return text;
  return text.replace(/(?:^|(?<=[.!?] )|(?<=[.!?]\n)|(?<=\n))\s*([a-z])/g, (m, c) => m.slice(0, -1) + c.toUpperCase());
}

export function humanize(input, lex = loadLexicon()) {
  const urls = [];
  let text = input.replace(URL_RE, m => { urls.push(m); return `\x00URL${urls.length - 1}\x00`; });
  let inv, typo, lexi;
  [text, inv] = passInvisible(text, lex);
  [text, typo] = passTypographic(text, lex);
  [text, lexi] = passLexical(text, lex);
  text = restoreCapitals(input, text);
  urls.forEach((u, i) => { text = text.replaceAll(`\x00URL${i}\x00`, u); });
  return { text: text.trim() + "\n", report: { invisible: inv, typographic: typo, lexical: lexi, structures: scanStructures(text, lex) } };
}

function renderReport(r) {
  const out = [];
  const head = t => out.push("", t, "-".repeat(t.length));
  const total = [...r.invisible, ...r.typographic, ...r.lexical].reduce((a, h) => a + h.count, 0);
  head("HUMANIZE REPORT");
  out.push(`${total} machine artefacts removed, ${r.structures.length} structural tells flagged for rewrite`);
  if (r.invisible.length) { head("1. INVISIBLE CHARACTERS"); for (const h of r.invisible) out.push(`  ${String(h.count).padStart(3)}x  ${h.name}  -> ${h.action}`); }
  if (r.typographic.length) { head("2. TYPOGRAPHY"); for (const h of r.typographic) out.push(`  ${String(h.count).padStart(3)}x  ${h.name}  -> ${h.to}`); }
  if (r.lexical.length) { head("3. SLOP LEXICON"); for (const h of r.lexical) out.push(`  ${String(h.count).padStart(3)}x  ${h.find}  -> ${h.replace}   [${h.family}]`); }
  if (r.structures.length) { head("4. STRUCTURAL TELLS  (not auto-fixed - rewrite these yourself)"); for (const h of r.structures) out.push(`  ${String(h.count).padStart(3)}x  ${h.name}`, `        ${h.fix}`); }
  if (!Object.values(r).some(v => v.length)) { head("CLEAN"); out.push("  Nothing to strip."); }
  console.error(out.join("\n") + "\n");
}

function main(argv) {
  const val = flag => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined; };
  const outPath = val("-o") ?? val("--out"), lexPath = val("--lexicon") ?? LEXICON;
  const taken = new Set([outPath, lexPath]);
  const input = argv.find(a => !a.startsWith("-") && !taken.has(a)) ?? (argv.includes("-") ? "-" : "-");
  const { text, report } = humanize(readFileSync(input === "-" ? 0 : input, "utf8"), loadLexicon(lexPath));
  if (argv.includes("--json")) { console.log(JSON.stringify({ text, report }, null, 2)); return; }
  if (outPath) { writeFileSync(outPath, text); console.error(`wrote ${outPath}`); } else process.stdout.write(text);
  if (argv.includes("--report")) renderReport(report);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
