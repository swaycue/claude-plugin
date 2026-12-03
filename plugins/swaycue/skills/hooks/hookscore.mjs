#!/usr/bin/env node
// Score Reel hooks on five text heuristics, rank a batch, or name the formula a
// hook uses. Ported from hookscore.py in instagram-agent-skill
// (https://github.com/Jakeschincariol/instagram-agent-skill), MIT,
// Copyright (c) 2026 Jake Schincariol. Notice in plugin/LICENSES.md.
//
// It catches bad hooks (greetings, preambles, nothing concrete, too long). It is
// not a view predictor: on the author's 74-hook test it separated real hooks
// from deliberately bad ones (AUC 0.83) but barely separated one creator's hits
// from their misses (AUC 0.56). Trust the retention graph over this score.
//
//   node hookscore.mjs hooks.txt            one hook per line, ranked
//   node hookscore.mjs --hook "one line"    score one
//   node hookscore.mjs - < hooks.txt        read stdin
//   node hookscore.mjs --classify --hook "one line"   name its formula
//   add --json for machine output
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const WORD_RE = /[A-Za-z0-9$%'’-]+/g;
const NUMBER_SRC = String.raw`\$\s?\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)?\s?(?:%|k\b|x\b|hrs?\b|hours?\b|mins?\b|minutes?\b|days?\b|weeks?\b|months?\b|years?\b)?`;
const NUMBER_ALL = new RegExp(NUMBER_SRC, "gi");
const NUMBER_AT_START = new RegExp(`^(?:${NUMBER_SRC})`, "i");
const PROPER_SRC = String.raw`(?<!^)\b[A-Z][a-z]{2,}\b`;
const PROPER_ALL = new RegExp(PROPER_SRC, "g");
const PROPER_AT_START = new RegExp(`^(?:${PROPER_SRC})`);
const HASHTAG_RE = /(?:^|\s)#\w+/;
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}☀-➿]/u;

const SPOKEN_NUMBERS = new Set("zero two three four five six seven eight nine ten eleven twelve fifteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million billion dozen half twice triple".split(" "));
const MONEY_WORDS = new Set("dollars dollar bucks grand percent cents millionaire billionaire revenue profit salary rent".split(" "));
const STAKES = new Set(("stop never wrong mistake mistakes lost lose losing cost costs broke broken failed failure fail nobody no not don't dont doesn't didn't can't won't " +
  "quit quitting fired deleted delete killed kills kill replaced replaces cut beat free paid charged hired saved first banned illegal worst hate hated wasted waste scam " +
  "lie lied lying truth secret hidden stole stolen before until instead but except unless problem risk danger warning regret wish should shouldn't still already only without versus vs actually").split(" "));
const WEAK_OPENERS = ["so", "ok", "okay", "hey", "hi", "hello", "guys", "yo", "alright", "welcome", "today", "basically", "honestly", "look", "listen", "um",
  "just", "let", "lets", "let's", "i wanted", "i want", "one of", "have you", "did you", "do you", "are you", "in this", "in today",
  "the thing", "a lot", "there is", "there are", "this is", "it is", "as a", "when it", "if you've", "you know"];
const IMPERATIVES = new Set("stop steal copy delete try watch read save use build make write send take start quit never always don't dont do put run check".split(" "));
const DEALBREAKERS = [
  [/^\s*(?:stop scrolling|don'?t scroll)/i, 'Opens with "stop scrolling". Asking for attention proves you have not earned it.'],
  [/\b(?:in (?:this|today'?s) (?:video|reel)|i'?m going to show you|i'?ll show you how)\b/i, "Video preamble. Delete it and open on the payoff."],
  [/^\s*(?:hey |hi |what'?s up |welcome )/i, "Greeting. Nobody came to the feed to be greeted."],
  [HASHTAG_RE, "Hashtag in the hook. Hashtags belong at the bottom of the caption, if anywhere."],
  [EMOJI_RE, "Emoji in the hook. On-screen text at hook size has room for words or for an emoji, not both."],
];
export const CHECKS = ["LENGTH", "SPECIFICITY", "STAKES", "FRONTLOAD", "ADDRESS"];

const clamp = n => Math.max(0, Math.min(100, n));
const words = text => text.replace(/(?<=\d),(?=\d)/g, "").match(WORD_RE) ?? [];
const lower = text => words(text).map(w => w.toLowerCase().replace(/^['’]+|['’]+$/g, ""));

function checkLength(text) {
  const n = words(text).length, chars = [...text.trim()].length;
  let score = n >= 5 && n <= 12 ? 100 : n < 5 ? clamp(100 - (5 - n) * 20) : clamp(100 - (n - 12) * 11);
  if (chars > 60) score -= 12;
  return [clamp(score), `${n} words, ${chars} chars, ~${(n / 2.75).toFixed(1)}s spoken (want 5-12 words)`];
}

function checkSpecificity(text) {
  const nums = [...text.matchAll(NUMBER_ALL)].map(m => m[0].trim()).filter(Boolean);
  const propers = [...new Set([...text.matchAll(PROPER_ALL)].map(m => m[0]))].sort();
  const spoken = lower(text).filter(w => SPOKEN_NUMBERS.has(w) || MONEY_WORDS.has(w));
  const hits = nums.length + propers.length + spoken.length;
  const found = [...nums.slice(0, 2), ...propers.slice(0, 2), ...spoken.slice(0, 2)].join(", ");
  return [hits === 0 ? 15 : clamp(45 + hits * 30), `${hits} concrete marker(s)` + (found ? `: ${found}` : " - no number, no name, nothing checkable")];
}

function checkStakes(text) {
  const markers = [...new Set(lower(text).filter(w => STAKES.has(w)))].sort();
  if (/\$\s?\d/.test(text)) markers.push("a price");
  const n = markers.length;
  return [n === 0 ? 20 : n === 1 ? 70 : 100, `${n} tension marker(s)` + (n ? `: ${markers.slice(0, 4).join(", ")}` : " - nothing is at stake in this line")];
}

function checkFrontload(text) {
  const w = words(text);
  if (!w.length) return [0, "empty"];
  const low = lower(text), opener = low.slice(0, 2).join(" ");
  const weak = WEAK_OPENERS.find(x => opener.startsWith(x) || low[0] === x);
  const payload = low.findIndex((t, i) => STAKES.has(t) || SPOKEN_NUMBERS.has(t) || MONEY_WORDS.has(t) || NUMBER_AT_START.test(w[i]) || (i > 0 && PROPER_AT_START.test(w[i])));
  const [base, where] = payload < 0 ? [30, "no payload word anywhere in the line"]
    : payload <= 3 ? [100, `payload at word ${payload + 1}`]
    : payload <= 6 ? [70, `payload at word ${payload + 1}, could move forward`]
    : [40, `payload at word ${payload + 1}, too late`];
  return [clamp(base - (weak ? 30 : 0)), where + (weak ? `; weak opener "${weak}"` : "")];
}

function checkAddress(text) {
  const low = text.toLowerCase(), w = lower(text);
  if (/\b(you|your|you're|youre|yourself)\b/.test(low)) return [100, "speaks to the viewer"];
  if (w.length && IMPERATIVES.has(w[0])) return [90, `imperative opener ("${w[0]}")`];
  if (/\b(i|my|me|we|our)\b/.test(low)) return [70, "first person, no viewer named"];
  return [35, "third person, nobody in the room"];
}

const round1 = n => Math.round(n * 10) / 10;

/** Score one spoken hook line. */
export function scoreHook(text) {
  const results = { LENGTH: checkLength(text), SPECIFICITY: checkSpecificity(text), STAKES: checkStakes(text), FRONTLOAD: checkFrontload(text), ADDRESS: checkAddress(text) };
  const flags = DEALBREAKERS.filter(([re]) => re.test(text)).map(([, msg]) => msg);
  const scores = CHECKS.map(c => results[c][0]);
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length, min = Math.min(...scores);
  const overall = clamp(mean * 0.6 + min * 0.4 - flags.length * 15);
  const verdict = overall >= 70 && min >= 55 && !flags.length ? "STRONG" : overall >= 50 ? "OK" : "WEAK";
  const weakest = CHECKS.reduce((a, c) => (results[c][0] < results[a][0] ? c : a), CHECKS[0]);
  return { hook: text, checks: Object.fromEntries(CHECKS.map(c => [c, { score: round1(results[c][0]), detail: results[c][1] }])), weakest, flags, score: round1(overall), verdict };
}

let formulas;
export function loadFormulas() {
  formulas ??= JSON.parse(readFileSync(fileURLToPath(new URL("./hooks.json", import.meta.url)), "utf8"));
  return formulas;
}

/** The formula a hook found in the wild uses, most specific first, or null. */
export function classifyHook(text) {
  const { hooks, classify_order: order } = loadFormulas();
  for (const id of order) {
    const h = hooks.find(x => x.id === id);
    if (h && new RegExp(h.match, "i").test(text)) return { id: h.id, name: h.name };
  }
  return null;
}

const bar = (score, width = 24) => { const f = Math.round((score / 100) * width); return "#".repeat(f) + ".".repeat(width - f); };

function printOne(r) {
  const out = ["", "HOOK SCORE", "=".repeat(62), `  "${r.hook.trim()}"`, ""];
  for (const c of CHECKS) out.push(`  ${c.padEnd(13)} ${bar(r.checks[c].score)} ${r.checks[c].score.toFixed(1).padStart(5)}`, `  ${"".padEnd(13)} ${r.checks[c].detail}`);
  out.push("-".repeat(62), `  ${"HOOK SCORE".padEnd(13)} ${bar(r.score)} ${r.score.toFixed(1).padStart(5)}   ${r.verdict}`);
  for (const f of r.flags) out.push("", `  DEALBREAKER  ${f}`);
  if (r.verdict !== "STRONG") out.push("", `  Weakest property: ${r.weakest}. Fix that one and re-run.`);
  console.log(out.join("\n") + "\n");
}

function printTable(rows) {
  const out = ["", "HOOK RANKING", "=".repeat(78)];
  rows.forEach((r, i) => {
    const hook = r.hook.length <= 62 ? r.hook : r.hook.slice(0, 59) + "...";
    out.push(`${i === 0 ? "->" : "  "} ${r.score.toFixed(1).padStart(5)} ${r.verdict.padEnd(7)} ${hook}`, `        weakest: ${r.weakest} (${Math.round(r.checks[r.weakest].score)})`);
    for (const f of r.flags) out.push(`        dealbreaker: ${f}`);
  });
  out.push("", "Shoot the top one. If the top one is under 50, none of these are the hook.", "");
  console.log(out.join("\n"));
}

function main(argv) {
  const json = argv.includes("--json"), classify = argv.includes("--classify");
  const hi = argv.indexOf("--hook");
  let lines;
  if (hi >= 0) lines = [argv[hi + 1] ?? ""];
  else {
    const input = argv.find(a => !a.startsWith("--")) ?? "-";
    lines = readFileSync(input === "-" ? 0 : input, "utf8").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  }
  lines = lines.filter(l => l.trim());
  if (!lines.length) { console.error("nothing to score"); process.exit(2); }
  if (classify) {
    const rows = lines.map(hook => ({ hook, formula: classifyHook(hook) }));
    if (json) console.log(JSON.stringify(rows.length > 1 ? rows : rows[0], null, 2));
    else for (const r of rows) console.log(`${r.formula ? `#${r.formula.id} ${r.formula.name}` : "no formula matched"}\t${r.hook}`);
    return;
  }
  const rows = lines.map(scoreHook);
  if (json) console.log(JSON.stringify(rows.length > 1 ? rows : rows[0], null, 2));
  else if (rows.length === 1) printOne(rows[0]);
  else printTable([...rows].sort((a, b) => b.score - a.score));
  process.exitCode = Math.max(...rows.map(r => r.score)) >= 70 ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
