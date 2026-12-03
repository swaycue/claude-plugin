// Shared by humanize.mjs and detect.mjs: the slop lexicon and its patterns.
// Ported from instagram-agent-skill (https://github.com/Jakeschincariol/instagram-agent-skill),
// MIT, Copyright (c) 2026 Jake Schincariol. Notice in plugin/LICENSES.md.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const LEXICON = fileURLToPath(new URL("./slop.json", import.meta.url));
export const loadLexicon = (path = LEXICON) => JSON.parse(readFileSync(path, "utf8"));

/** A Python pattern from slop.json as a JS RegExp: leading (?flags) become flags, \UXXXXXXXX becomes \u{...}. */
export function pyRegex(source, extraFlags = "") {
  let src = source, flags = new Set(["g", ...extraFlags]);
  const lead = src.match(/^\(\?([imsx]+)\)/);
  if (lead) { for (const f of lead[1]) flags.add(f); src = src.slice(lead[0].length); }
  if (/\\U[0-9A-Fa-f]{8}/.test(src) || /[\u{10000}-\u{10FFFF}]/u.test(src)) {
    src = src.replace(/\\U([0-9A-Fa-f]{8})/g, (_, h) => `\\u{${parseInt(h, 16).toString(16)}}`);
    flags.add("u");
  }
  return new RegExp(src, [...flags].join(""));
}

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\\-]/g, "\\$&");
/** A lexicon entry as a whole-word, case-insensitive pattern where any run of spaces matches. */
export const termRegex = find => new RegExp(`\\b${escapeRe(find).replace(/ /g, "\\s+")}\\b`, "gi");

export const count = (re, text) => (text.match(re) ?? []).length;

/** Structural tells present in text: [{ id, name, fix, count }]. */
export function structures(text, lex) {
  const out = [];
  for (const s of lex.structures) {
    let re;
    try { re = pyRegex(s.regex, "m"); } catch { continue; }
    const n = count(re, text);
    if (n) out.push({ id: s.id, name: s.name, fix: s.fix, count: n });
  }
  return out;
}
