#!/usr/bin/env node
// Rank collected Reels by how far each beat its own account (views divided by
// the account's median recent views), name the hook formula each used and score
// the hook. Raw views are not evidence: 400,000 views on a 2M-follower account
// is a quiet day; on a 4,000-follower account it is something worth copying.
// Ported from swipe.py in instagram-agent-skill
// (https://github.com/Jakeschincariol/instagram-agent-skill), MIT,
// Copyright (c) 2026 Jake Schincariol. Notice in plugin/LICENSES.md.
//
// Input: a tab-separated file with a header naming the columns, at least
// `views` and `hook`; `median` (the account's typical recent views) is the
// baseline, `followers` the fallback.
//
//   node swipe.mjs captured.tsv [--out swipe.md] [--json]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { classifyHook, scoreHook } from "../hooks/hookscore.mjs";

const WORD_RE = /[A-Za-z0-9$%'’-]+/g;
const digits = v => { const d = String(v ?? "").replace(/[^\d]/g, ""); return d ? Number(d) : null; };

export function readRows(raw) {
  const lines = raw.split(/\r?\n/).filter(l => l.trim() && !l.trimStart().startsWith("#"));
  if (!lines.length) return [];
  const head = lines[0].split("\t").map(c => c.trim().toLowerCase());
  const [cols, body] = head.includes("views") && head.includes("hook") ? [head, lines.slice(1)] : [["account", "followers", "views", "hook"], lines];
  const rows = [];
  for (const line of body) {
    const cells = line.split("\t").map(c => c.trim());
    const r = Object.fromEntries(cols.map((c, i) => [c, cells[i] ?? ""]));
    r.views = digits(r.views) ?? 0;
    r.followers = digits(r.followers);
    r.median = digits(r.median);
    if (r.views && r.hook) rows.push(r);
  }
  return rows;
}

function median(xs) {
  const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const med = (items, key) => { const v = items.map(i => i[key]).filter(x => x != null); return v.length ? Math.round(median(v) * 10) / 10 : null; };

export function analyse(rows) {
  const usedMedian = rows.some(r => r.median);
  for (const r of rows) {
    r.baseline = r.median || r.followers || 0;
    r.outlier = r.baseline ? Math.round((r.views / r.baseline) * 100) / 100 : null;
    const f = classifyHook(r.hook);
    r.formula_id = f?.id ?? null;
    r.formula = f?.name ?? "unclassified";
    r.words = (r.hook.match(WORD_RE) ?? []).length;
    const s = scoreHook(r.hook);
    r.hook_score = s.score;
    r.hook_verdict = s.verdict;
  }
  const ranked = [...rows].sort((a, b) => (b.outlier || 0) - (a.outlier || 0));
  const third = Math.max(1, Math.floor(ranked.length / 3));
  const top = ranked.slice(0, third), bottom = ranked.slice(-third);
  const counts = new Map();
  for (const r of top) counts.set(r.formula, (counts.get(r.formula) ?? 0) + 1);
  return {
    baseline: usedMedian ? "account median" : "follower count",
    n: ranked.length,
    accounts: new Set(ranked.map(r => r.account ?? "")).size,
    reels: ranked,
    top_formulas: [...counts].sort((a, b) => b[1] - a[1]),
    top_hook_score: med(top, "hook_score"), bottom_hook_score: med(bottom, "hook_score"),
    top_words: med(top, "words"), bottom_words: med(bottom, "words"),
    unclassified: ranked.filter(r => r.formula === "unclassified").length,
  };
}

const n = v => v.toLocaleString("en-US");

function render(a) {
  const head = `SWIPE FILE  ·  ${a.n} reels  ·  ${a.accounts} accounts  ·  baseline: ${a.baseline}`;
  const rule = c => c.repeat(Math.max(head.length, 78));
  const out = ["", head, rule("=")];
  for (const r of a.reels) {
    const mult = r.outlier ? `${r.outlier.toFixed(1)}x` : "   ?";
    const fid = r.formula_id ? `#${String(r.formula_id).padEnd(2)}` : "-  ";
    out.push(`  ${mult.padStart(7)}  hook ${Math.round(r.hook_score).toString().padStart(3)}  ${fid} ${r.formula.slice(0, 22).padEnd(22)} ${(r.account ?? "").slice(0, 16).padEnd(16)} ${n(r.views).padStart(9)}`,
      `           "${r.hook.slice(0, 96)}"`);
  }
  out.push(rule("-"), "WHAT IS WORKING IN THIS BATCH");
  if (a.top_formulas.length) out.push("  top third by outlier:  " + a.top_formulas.slice(0, 4).map(([f, c]) => `${f} x${c}`).join(", "));
  if (a.top_hook_score != null) out.push(`  median hook score:     top ${Math.round(a.top_hook_score)}  vs bottom ${Math.round(a.bottom_hook_score)}`);
  out.push(`  median hook length:    top ${a.top_words} words  vs bottom ${a.bottom_words} words`,
    `  unclassified:          ${a.unclassified} of ${a.n}. Read those by hand, they are where a formula you do not have yet is hiding.`,
    "", "  A hand-collected batch is evidence, not proof. Twelve reels shows you nothing;", "  forty across six accounts shows you something. Collect more before you believe it.", "");
  console.log(out.join("\n"));
}

export function toMarkdown(a) {
  const lines = ["# Swipe file", "", `${a.n} reels across ${a.accounts} accounts. Ranked by multiple over ${a.baseline}.`, ""];
  for (const r of a.reels) {
    lines.push(`## ${r.outlier ? `${r.outlier.toFixed(1)}x` : "?"}  ${r.formula}  (${r.account ?? ""})`, `- views: ${n(r.views)}  baseline: ${n(r.baseline)}`,
      `- hook score: ${r.hook_score}  words: ${r.words}`, `- hook: "${r.hook}"`, "");
  }
  return lines.join("\n") + "\n";
}

function main(argv) {
  const oi = argv.indexOf("--out"), out = oi >= 0 ? argv[oi + 1] : undefined;
  const input = argv.find((a, i) => !a.startsWith("--") && !(oi >= 0 && i === oi + 1)) ?? "-";
  const rows = readRows(readFileSync(input === "-" ? 0 : input, "utf8"));
  if (!rows.length) { console.error("no usable rows. Need a tab-separated file with at least views and hook."); process.exit(2); }
  const a = analyse(rows);
  if (argv.includes("--json")) console.log(JSON.stringify(a, null, 2));
  else render(a);
  if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, toMarkdown(a)); console.error(`wrote ${out}`); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
