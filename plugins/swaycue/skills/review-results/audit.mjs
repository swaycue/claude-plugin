#!/usr/bin/env node
// Post-mortem numbers for an account's own posts. Raw views mostly follow
// follower count, so this ranks on the outlier multiple (views divided by the
// account's own median views) and sends per reach (shares divided by reach),
// then separates a hook problem (it did not travel) from a profile problem
// (it travelled and nobody followed). Method from ig-audit in
// instagram-agent-skill (https://github.com/Jakeschincariol/instagram-agent-skill),
// MIT, Copyright (c) 2026 Jake Schincariol. Notice in plugin/LICENSES.md.
//
// Input: a JSON array of posts. Each needs `id` and `views`; the rest are
// optional and a missing one is unknown, never zero:
//   { id, label, views, reach, shares, saves, follows, avgWatchSeconds,
//     nonFollowerReachPct, hold3sPct, lengthSeconds, formula, format, postedAt }
//
//   node audit.mjs posts.json [--json]
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const num = v => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const ratio = (a, b) => (a == null || !b ? null : a / b);
const round = (v, d) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
function median(xs) {
  const s = xs.filter(x => x != null).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const mean = xs => { const v = xs.filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };

export function lengthBand(seconds) {
  if (seconds == null) return null;
  return seconds < 15 ? "under 15s" : seconds <= 30 ? "15-30s" : seconds <= 60 ? "30-60s" : "over 60s";
}

/** Rank posts and diagnose each one against this account's own medians. */
export function audit(input) {
  const posts = input.map(p => ({
    id: String(p.id), label: p.label ?? null, views: num(p.views), reach: num(p.reach), shares: num(p.shares), saves: num(p.saves),
    follows: num(p.follows), avgWatchSeconds: num(p.avgWatchSeconds), nonFollowerReachPct: num(p.nonFollowerReachPct), hold3sPct: num(p.hold3sPct),
    lengthSeconds: num(p.lengthSeconds), formula: p.formula ?? null, format: p.format ?? null, postedAt: p.postedAt ?? null,
  })).filter(p => p.views != null);
  const medianViews = median(posts.map(p => p.views));
  for (const p of posts) {
    p.outlier = round(ratio(p.views, medianViews), 2);
    p.sendsPerReach = round(ratio(p.shares, p.reach), 4);
    p.followsPerReach = round(ratio(p.follows, p.reach), 4);
    p.savesPerReach = round(ratio(p.saves, p.reach), 4);
    p.lengthBand = lengthBand(p.lengthSeconds);
  }
  const base = {
    nonFollower: median(posts.map(p => p.nonFollowerReachPct)), follows: median(posts.map(p => p.followsPerReach)), hold: median(posts.map(p => p.hold3sPct)),
  };
  for (const p of posts) {
    // Relative to this account: a post is judged against the account's own medians, not a universal number.
    const travelled = p.outlier != null && p.outlier >= 1 && (p.nonFollowerReachPct == null || base.nonFollower == null || p.nonFollowerReachPct >= base.nonFollower);
    if (p.outlier != null && p.outlier < 1) p.diagnosis = p.hold3sPct != null && base.hold != null && p.hold3sPct < base.hold ? "hook problem (low views, low hold at 3s)" : "did not travel (low views; hold at 3s unknown or normal)";
    else if (travelled && p.followsPerReach != null && base.follows != null && p.followsPerReach < base.follows) p.diagnosis = "profile problem (it travelled, few follows)";
    else p.diagnosis = p.outlier == null ? "unknown" : "worked";
  }
  const ranked = [...posts].sort((a, b) => (b.outlier ?? -1) - (a.outlier ?? -1) || (b.sendsPerReach ?? -1) - (a.sendsPerReach ?? -1));
  const k = Math.min(5, Math.floor(ranked.length / 2));
  const top = ranked.slice(0, k), bottom = k ? ranked.slice(-k) : [];
  const groups = key => {
    const out = {};
    for (const p of posts) if (p[key] != null) (out[p[key]] ??= []).push(p.outlier);
    return Object.fromEntries(Object.entries(out).map(([g, xs]) => [g, { n: xs.length, meanOutlier: round(mean(xs), 2) }]).sort((a, b) => b[1].meanOutlier - a[1].meanOutlier));
  };
  return {
    n: posts.length, medianViews,
    confidence: posts.length >= 30 ? "a pattern is visible at this size" : posts.length >= 12 ? "weak: treat any pattern as a lead" : "too few posts to show a pattern",
    ranked, top, bottom,
    hold3s: { top: round(mean(top.map(p => p.hold3sPct)), 1), bottom: round(mean(bottom.map(p => p.hold3sPct)), 1) },
    byFormula: groups("formula"), byFormat: groups("format"), byLength: groups("lengthBand"),
    unknown: ["reach", "shares", "follows", "hold3sPct", "nonFollowerReachPct"].filter(f => posts.some(p => p[f] == null)),
  };
}

const pct = v => (v == null ? "?" : `${round(v * 100, 2)}%`);
const line = p => `  ${p.outlier == null ? "  ?" : `${p.outlier.toFixed(1)}x`.padStart(6)}  ${(p.label ?? p.id).slice(0, 28).padEnd(28)} ${String(p.views.toLocaleString("en-US")).padStart(9)} views  sends/reach ${pct(p.sendsPerReach)}  follows/reach ${pct(p.followsPerReach)}  hold@3s ${p.hold3sPct == null ? "?" : `${p.hold3sPct}%`}  ${p.diagnosis}`;

function render(a) {
  const out = ["", `AUDIT  ·  ${a.n} posts  ·  median views ${a.medianViews?.toLocaleString("en-US") ?? "?"}  ·  ${a.confidence}`, "=".repeat(78), "TOP BY OUTLIER MULTIPLE", ...a.top.map(line), "", "BOTTOM", ...a.bottom.map(line), ""];
  if (a.hold3s.top != null && a.hold3s.bottom != null) out.push(`HOLD AT 3s  top ${a.hold3s.top}%  vs bottom ${a.hold3s.bottom}%`);
  for (const [name, g] of [["FORMULA", a.byFormula], ["FORMAT", a.byFormat], ["LENGTH", a.byLength]]) {
    if (Object.keys(g).length) out.push(`${name.padEnd(10)} ` + Object.entries(g).map(([k, v]) => `${k} ${v.meanOutlier}x (n=${v.n})`).join(" · "));
  }
  if (a.unknown.length) out.push("", `Unknown for some posts: ${a.unknown.join(", ")}. Unknown is not zero.`);
  console.log(out.join("\n") + "\n");
}

function main(argv) {
  const input = argv.find(a => !a.startsWith("--")) ?? "-";
  const data = JSON.parse(readFileSync(input === "-" ? 0 : input, "utf8"));
  if (!Array.isArray(data) || !data.length) { console.error("Need a JSON array of posts with id and views."); process.exit(2); }
  const a = audit(data);
  if (argv.includes("--json")) console.log(JSON.stringify(a, null, 2));
  else render(a);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
