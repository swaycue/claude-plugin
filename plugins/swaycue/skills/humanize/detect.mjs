#!/usr/bin/env node
// Five local checks for how machine-written a draft looks: BURSTINESS (sentence
// length variation), SPECIFICITY (numbers and names), SLOP DENSITY (lexicon
// hits), FINGERPRINT (invisible characters, em dashes, curly quotes) and VOICE
// (contractions, person, structural tells). Each is a human score from 0 to 100.
// These are NOT GPTZero, Originality, Copyleaks, Winston or Turnitin and cannot
// promise their verdict. Nothing is uploaded.
// Ported from detect.py in instagram-agent-skill
// (https://github.com/Jakeschincariol/instagram-agent-skill), MIT,
// Copyright (c) 2026 Jake Schincariol. Notice in plugin/LICENSES.md.
//
//   node detect.mjs draft.txt [after.txt] [--json] [--lexicon slop.json]
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { LEXICON, count, loadLexicon, structures, termRegex } from "./lexicon.mjs";

const SENT_RE = /[^.!?\n]+[.!?]*/g;
const WORD_RE = /[A-Za-z']+/g;
const CONTRACTIONS = /\b\w+'(?:s|t|re|ve|ll|d|m)\b/gi;
const PRONOUNS = /\b(i|me|my|mine|we|us|our|you|your)\b/gi;
const NUMBERS = /\b\d[\d,.]*%?\b|\$\d/g;
const PROPER = /(?<![.!?]\s)(?<!^)\b[A-Z][a-z]{2,}\b/gm;
export const CHECKS = ["BURSTINESS", "SPECIFICITY", "SLOP DENSITY", "FINGERPRINT", "VOICE"];

const clamp = n => Math.max(0, Math.min(100, n));
const scale = (v, human, machine) => (human === machine ? 50 : clamp(((v - machine) / (human - machine)) * 100));
const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length;
const pstdev = xs => { const m = mean(xs); return Math.sqrt(mean(xs.map(x => (x - m) ** 2))); };
const words = t => t.match(WORD_RE) ?? [];
const sentences = t => (t.match(SENT_RE) ?? []).map(s => s.trim()).filter(s => s.split(/\s+/).filter(Boolean).length > 2);

function burstiness(text) {
  const lens = sentences(text).map(s => s.split(/\s+/).filter(Boolean).length);
  if (lens.length < 4) return [50, "too short to judge"];
  const m = mean(lens), cv = m ? pstdev(lens) / m : 0;
  return [scale(cv, 0.7, 0.22), `variation ${cv.toFixed(2)} across ${lens.length} sentences (want 0.55+)`];
}

function specificity(text) {
  const w = words(text);
  if (w.length < 25) return [50, "too short to judge"];
  const hits = count(NUMBERS, text) + new Set(text.match(PROPER) ?? []).size, density = (hits * 100) / w.length;
  return [scale(density, 6.0, 0.5), `${hits} concrete markers, ${density.toFixed(1)} per 100 words (want 4+)`];
}

function slop(text, lex) {
  const w = words(text);
  if (!w.length) return [50, "empty"];
  let hits = 0; const found = [];
  for (const e of [...lex.words, ...lex.phrases]) { const n = count(termRegex(e.find), text); if (n) { hits += n; found.push(e.find); } }
  const density = (hits * 100) / w.length;
  let detail = `${hits} stock terms, ${density.toFixed(1)} per 100 words`;
  if (found.length) detail += ` (${found.sort().slice(0, 4).join(", ")}${found.length > 4 ? ", ..." : ""})`;
  return [scale(density, 0, 4.0), detail];
}

function fingerprint(text) {
  const n = chars => [...text].filter(c => chars.includes(c)).length;
  const invisible = count(/\p{Cf}/gu, text), em = n("—"), curly = n("‘’“”"), ellip = n("…"), nbsp = n("   ");
  const per1k = ((invisible * 4 + em * 2 + curly + ellip + nbsp) * 1000) / Math.max(text.length, 1);
  return [scale(per1k, 0, 12.0), `${invisible} invisible, ${em} em dash, ${curly} curly quote, ${ellip} ellipsis, ${nbsp} hard space`];
}

function voice(text, lex) {
  const w = words(text);
  if (w.length < 25) return [50, "too short to judge"];
  const per100 = 100 / w.length;
  const contractions = count(CONTRACTIONS, text) * per100, person = count(PRONOUNS, text) * per100;
  const found = structures(text, lex), tells = found.reduce((a, s) => a + s.count, 0), names = found.map(s => s.id);
  const bullets = [...text.matchAll(/^\s*[-*•]\s+(.+)$/gm)].map(m => m[1].split(/\s+/).filter(Boolean).length);
  let score = scale(contractions, 3.0, 0) * 0.35 + scale(person, 8.0, 1.0) * 0.35 + clamp(100 - tells * 22) * 0.3;
  if (bullets.length >= 3 && pstdev(bullets) < 1.6) { score -= 12; names.push("uniform-bullets"); }
  let detail = `${contractions.toFixed(1)} contractions, ${person.toFixed(1)} personal pronouns per 100 words, ${tells} structural tell(s)`;
  if (names.length) detail += ` [${names.slice(0, 4).join(", ")}]`;
  return [clamp(score), detail];
}

const round1 = n => Math.round(n * 10) / 10;

export function detect(text, lex = loadLexicon()) {
  const r = { BURSTINESS: burstiness(text), SPECIFICITY: specificity(text), "SLOP DENSITY": slop(text, lex), FINGERPRINT: fingerprint(text), VOICE: voice(text, lex) };
  const scores = CHECKS.map(c => r[c][0]), min = Math.min(...scores);
  const overall = mean(scores) * 0.6 + min * 0.4;
  const verdict = overall >= 70 && min >= 55 ? "PASS" : overall >= 50 ? "REVIEW" : "FLAGGED";
  const weakest = CHECKS.reduce((a, c) => (r[c][0] < r[a][0] ? c : a), CHECKS[0]);
  return { checks: Object.fromEntries(CHECKS.map(c => [c, { score: round1(r[c][0]), detail: r[c][1] }])), human_score: round1(overall), verdict, weakest };
}

const bar = (s, w = 24) => { const f = Math.round((s / 100) * w); return "#".repeat(f) + ".".repeat(w - f); };

function render(p, label) {
  const title = "AI DETECTION PANEL" + (label ? `  -  ${label}` : "");
  const out = ["", title, "=".repeat(Math.max(title.length, 62))];
  for (const c of CHECKS) out.push(`  ${c.padEnd(13)} ${bar(p.checks[c].score)} ${p.checks[c].score.toFixed(1).padStart(5)}`, `  ${"".padEnd(13)} ${p.checks[c].detail}`);
  out.push("-".repeat(62), `  ${"HUMAN SCORE".padEnd(13)} ${bar(p.human_score)} ${p.human_score.toFixed(1).padStart(5)}   ${p.verdict}`);
  if (p.verdict !== "PASS") out.push("", `  Weakest signal: ${p.weakest}. Fix that first.`);
  console.log(out.join("\n") + "\n");
}

function main(argv) {
  const li = argv.indexOf("--lexicon"), lex = loadLexicon(li >= 0 ? argv[li + 1] : LEXICON);
  const files = argv.filter((a, i) => !a.startsWith("--") && !(li >= 0 && i === li + 1));
  const inputs = (files.length ? files : ["-"]).slice(0, 2);
  const payload = inputs.map(f => ({ source: f, ...detect(readFileSync(f === "-" ? 0 : f, "utf8"), lex) }));
  if (argv.includes("--json")) { console.log(JSON.stringify(payload.length > 1 ? payload : payload[0], null, 2)); return; }
  for (const p of payload) render(p, payload.length > 1 ? basename(p.source) : null);
  if (payload.length > 1) {
    const [a, b] = payload, d = b.human_score - a.human_score;
    console.log(`  ${a.human_score.toFixed(1)} ${a.verdict}  ->  ${b.human_score.toFixed(1)} ${b.verdict}   (${d >= 0 ? "+" : ""}${d.toFixed(1)})\n`);
  }
  process.exitCode = payload.at(-1).verdict === "PASS" ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
