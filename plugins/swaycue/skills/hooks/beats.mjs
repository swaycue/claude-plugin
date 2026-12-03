#!/usr/bin/env node
// Turn a Reel script (one beat per line) into a timed beat sheet before it is
// filmed, and flag a hook past 3 seconds, a beat over 4 seconds, three beats in
// a row with nothing concrete, no loop back to the hook, and the gap to a target
// length. Timings are an estimate from word count at a speaking rate (165 wpm by
// default; most people land between 150 and 200).
// Ported from beats.py in instagram-agent-skill
// (https://github.com/Jakeschincariol/instagram-agent-skill), MIT,
// Copyright (c) 2026 Jake Schincariol. Notice in plugin/LICENSES.md.
//
//   node beats.mjs script.txt [--target 30] [--wpm 185] [--json]
//   node beats.mjs - < script.txt
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const WORD_RE = /[A-Za-z0-9$%'’-]+/g;
const SENT_RE = /[^.!?]+[.!?]*/g;
const CONCRETE_RE = /\$\s?\d|\b\d[\d,.]*\b|(?<!^)\b[A-Z][a-z]{2,}\b/gm;
const STOPWORDS = new Set(("the a an and or but if of to in on for with that this it is are was were be been you your i my me we our they them he she " +
  "so just not no do did does have has had will can at as by from out up off one all").split(" "));
const HOOK_WINDOW = 3.0, MAX_BEAT = 4.0, ABSTRACT_RUN = 3;

const words = text => text.replace(/(?<=\d),(?=\d)/g, "").match(WORD_RE) ?? [];
const pretty = token => token.replace(/(\d)(?=(\d{3})+$)/g, "$1,");
const round2 = n => Math.round(n * 100) / 100;
const tc = seconds => `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, "0")}`;

function splitBeats(raw, wps) {
  const beats = [];
  for (const line of raw.split(/\r?\n/).map(l => l.trim())) {
    if (!line) continue;
    if (words(line).length / wps <= MAX_BEAT * 1.5) { beats.push(line); continue; }
    let buf = "";
    for (const part of (line.match(SENT_RE) ?? []).map(p => p.trim()).filter(Boolean)) {
      const candidate = `${buf} ${part}`.trim();
      if (buf && words(candidate).length / wps > MAX_BEAT) { beats.push(buf); buf = part; } else buf = candidate;
    }
    if (buf) beats.push(buf);
  }
  return beats;
}

export function analyse(raw, { wpm = 165, target = null } = {}) {
  const wps = wpm / 60;
  const beats = splitBeats(raw, wps);
  if (!beats.length) return null;
  const rows = [];
  let clock = 0;
  beats.forEach((text, i) => {
    const n = words(text).length, dur = n / wps;
    rows.push({ n: i + 1, start: round2(clock), dur: round2(dur), words: n, text, concrete: (text.match(CONCRETE_RE) ?? []).length, label: "", flags: [] });
    clock += dur;
  });
  const total = clock;
  for (const r of rows) if (r.n === 1 || r.start + r.dur <= HOOK_WINDOW) r.label = "HOOK";
  const last = rows.at(-1);
  last.label = last.label !== "HOOK" ? "CTA" : "HOOK/CTA";
  const half = total / 2;
  for (const r of rows) if (!r.label && r.start <= half && half < r.start + r.dur) r.label = "MID";

  const notes = [];
  const first = rows[0];
  if (first.dur > HOOK_WINDOW) {
    first.flags.push(`hook runs ${first.dur.toFixed(1)}s, past the ${HOOK_WINDOW.toFixed(0)}s mark`);
    notes.push(`Beat 1 takes ${first.dur.toFixed(1)}s to say. Cut it to ${Math.floor(HOOK_WINDOW * wps)} words or fewer, or the hook lands after the decision has been made.`);
  }
  if (first.concrete === 0) notes.push("Beat 1 has no number and no name in it. Hooks without something checkable are the ones that get scrolled.");
  for (const r of rows) if (r.dur > MAX_BEAT) r.flags.push(`${r.dur.toFixed(1)}s on one beat`);
  const long = rows.filter(r => r.dur > MAX_BEAT).map(r => r.n);
  if (long.length) notes.push(`Beat(s) ${long.join(", ")} run past ${MAX_BEAT.toFixed(0)}s. Either split the line or change what is on screen inside it. A static frame is where people leave.`);
  let run = 0, start = null;
  for (const r of rows) {
    if (r.concrete === 0) {
      run += 1;
      start ??= r.n;
      if (run === ABSTRACT_RUN) notes.push(`Beats ${start}-${r.n} have nothing concrete in them. Put a number, a name or a price in one of them.`);
    } else { run = 0; start = null; }
  }
  const content = text => new Set(words(text).map(w => w.toLowerCase()).filter(w => !STOPWORDS.has(w)));
  const lastWords = content(last.text);
  const loop = [...content(first.text)].filter(w => lastWords.has(w)).map(pretty).sort();
  notes.push(loop.length
    ? `Loops: the last beat repeats "${loop.slice(0, 3).join(", ")}" from the hook. Second watches are free reach.`
    : "No loop. The last beat shares no word with the hook, so the video ends flat. Echoing one word from beat 1 is the cheapest replay you get.");
  if (target) {
    const delta = total - target;
    if (Math.abs(delta) <= target * 0.1) notes.push(`Length is on target (${total.toFixed(1)}s against ${target}s).`);
    else if (delta > 0) notes.push(`${delta.toFixed(1)}s over target. Cut about ${Math.floor(delta * wps)} words.`);
    else notes.push(`${(-delta).toFixed(1)}s under target. Either add ${Math.floor(-delta * wps)} words or shoot it short. Short is usually right.`);
  }
  return { wpm, target, total_seconds: round2(total), total_words: rows.reduce((a, r) => a + r.words, 0), beats: rows, notes };
}

function render(a) {
  const head = `BEAT SHEET  ·  ${a.total_words} words  ·  ~${a.total_seconds.toFixed(1)}s at ${a.wpm} wpm` + (a.target ? `  ·  target ${a.target}s` : "");
  const rule = n => n.repeat(Math.max(head.length, 72));
  const out = ["", head, rule("=")];
  for (const r of a.beats) {
    out.push(`  ${tc(r.start)}  ${r.dur.toFixed(1).padStart(4)}s  ${r.label ? r.label.padEnd(8) : " ".repeat(8)}${r.text}`);
    for (const f of r.flags) out.push(`  ${" ".repeat(6)}  ${" ".repeat(5)}  ${" ".repeat(8)}^ ${f}`);
  }
  out.push(rule("-"), ...a.notes.map(n => `  - ${n}`), "");
  console.log(out.join("\n"));
}

function main(argv) {
  const opt = flag => { const i = argv.indexOf(flag); return i >= 0 ? Number(argv[i + 1]) : undefined; };
  const skip = new Set([argv.indexOf("--target") + 1, argv.indexOf("--wpm") + 1].filter(i => i > 0));
  const input = argv.find((a, i) => !a.startsWith("--") && !skip.has(i)) ?? "-";
  const a = analyse(readFileSync(input === "-" ? 0 : input, "utf8"), { wpm: opt("--wpm") ?? 165, target: opt("--target") ?? null });
  if (!a) { console.error("empty script"); process.exit(2); }
  if (argv.includes("--json")) console.log(JSON.stringify(a, null, 2));
  else render(a);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
