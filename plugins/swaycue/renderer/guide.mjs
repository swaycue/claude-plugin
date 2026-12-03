import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";

const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };
const VIDEO_MIME = { ".mp4": "video/mp4", ".webm": "video/webm" };
const MAX_IMAGE_BYTES = 3_000_000;
const MAX_CLIP_BYTES = 4_000_000;

/** Escape every piece of text that reaches the page. */
export const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Escaped text with each {placeholder} marked so the creator cannot miss it. */
export const withPlaceholders = value => esc(value).replace(/\{([^{}]*)\}/g, (m) => `<mark class="ph">${m}</mark>`);

const list = value => (Array.isArray(value) ? value : []);
const text = value => (typeof value === "string" ? value : value == null ? "" : String(value));

export function parseGuide(input) {
  const g = typeof input === "string" ? JSON.parse(input) : input;
  if (!g || typeof g !== "object") throw new Error("The guide must be an object");
  if (!text(g.title).trim()) throw new Error("title is required");
  if (!Array.isArray(g.formats) || g.formats.length === 0) throw new Error("formats must list at least one format");
  return {
    title: text(g.title), topic: text(g.topic),
    doFirst: list(g.doFirst).map(d => (typeof d === "string" ? { body: d } : { body: text(d?.body), copyText: d?.copyText ? text(d.copyText) : undefined })),
    clipRules: list(g.clipRules).map(text),
    formats: g.formats.map((f, i) => ({
      name: text(f?.name) || `Format ${i + 1}`, reference: text(f?.reference), lengthSeconds: f?.lengthSeconds, cta: text(f?.cta), intro: text(f?.intro),
      shots: list(f?.shots).map(s => ({
        code: text(s?.code), setup: text(s?.setup), action: text(s?.action), lines: list(s?.lines).map(text), durationSeconds: s?.durationSeconds,
        frames: list(s?.frames).map(fr => ({ path: fr?.path ? text(fr.path) : undefined, caption: text(fr?.caption) })),
        clips: list(s?.clips).map(c => ({ path: c?.path ? text(c.path) : undefined, caption: text(c?.caption) })),
      })),
    })),
    sendList: list(g.sendList).map(text),
  };
}

async function embed(path, baseDir, warnings) {
  try {
    const mime = MIME[extname(path).toLowerCase()];
    if (!mime) throw new Error("not a png, jpg, webp or gif");
    const bytes = await readFile(resolve(baseDir, path));
    if (bytes.length > MAX_IMAGE_BYTES) throw new Error("larger than 3 MB; resize it first");
    return `data:${mime};base64,${bytes.toString("base64")}`;
  } catch (error) {
    warnings.push(`Frame not embedded (${path}): ${error.message}`);
    return null;
  }
}

/** A reference clip: an mp4 or webm becomes a silent looping video; a gif is shown as an image. */
async function embedClip(path, baseDir, warnings) {
  const ext = extname(path).toLowerCase();
  if (ext === ".gif") {
    const src = await embed(path, baseDir, warnings);
    return src ? { kind: "img", src } : null;
  }
  try {
    const mime = VIDEO_MIME[ext];
    if (!mime) throw new Error("not an mp4, webm or gif");
    const bytes = await readFile(resolve(baseDir, path));
    if (bytes.length > MAX_CLIP_BYTES) throw new Error("larger than 4 MB; cut it shorter or smaller first");
    return { kind: "video", src: `data:${mime};base64,${bytes.toString("base64")}` };
  } catch (error) {
    warnings.push(`Clip not embedded (${path}): ${error.message}`);
    return null;
  }
}

const seconds = n => (Number.isFinite(Number(n)) && n !== "" && n != null ? `${Math.round(Number(n))} s` : "");

const CSS = `:root{--bg:#f7f7f5;--card:#fff;--ink:#161616;--mute:#5a5a5a;--line:#dcdcdc;--accent:#a00d25;--ph:#fff1a8;--ph-ink:#4a3b00}
*{box-sizing:border-box}body{margin:0;font:16px/1.55 -apple-system,system-ui,"Segoe UI",sans-serif;color:var(--ink);background:var(--bg)}
main{max-width:1020px;margin:0 auto;padding:24px 16px 64px}h1{font-size:28px;margin:0 0 4px}.sub{color:var(--mute);margin:0 0 18px}
.box{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px 20px;margin:0 0 18px}
.box h2{font-size:14px;text-transform:uppercase;letter-spacing:.06em;margin:0 0 8px;color:var(--accent)}
.fmt{margin:34px 0 10px;padding-top:10px;border-top:3px solid var(--ink)}.fmt h2{font-size:24px;margin:0}
.tag{display:inline-block;background:var(--ink);color:#fff;border-radius:6px;padding:1px 9px;margin-right:8px;font-size:18px}
.meta{color:var(--mute);margin:2px 0 8px}.shot{display:grid;grid-template-columns:1fr auto;gap:18px;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;margin:12px 0;break-inside:avoid}
.shot h3{margin:0 0 8px;font-size:18px}dl{display:grid;grid-template-columns:72px 1fr;gap:6px 10px;margin:0}dt{font-weight:700;color:var(--mute)}dd{margin:0}
ol.say{margin:0;padding-left:20px}ol.say li{margin:4px 0;font-weight:600}
mark.ph{background:var(--ph);color:var(--ph-ink);border:1px dashed #b38f00;border-radius:4px;padding:0 4px;font-weight:700}
.refs{display:flex;gap:8px;flex-wrap:wrap;max-width:420px;justify-content:flex-end;align-content:flex-start}
figure{margin:0;width:130px}figure img,figure video{width:130px;border-radius:8px;display:block;border:1px solid var(--line);background:#000}
figure.clip{width:180px}figure.clip img,figure.clip video{width:180px}.cliptag{display:inline-block;font-size:11px;font-weight:700;letter-spacing:.05em;color:#fff;background:var(--accent);border-radius:4px;padding:0 5px;margin-right:4px}figcaption{font-size:12.5px;color:var(--mute);margin-top:3px;line-height:1.3}
.noframe{font-size:13px;color:var(--mute);font-style:italic}
pre{white-space:pre-wrap;background:#111;color:#f0f0f0;padding:14px;border-radius:10px;font-size:13px;margin:6px 0}
button.copy{font:inherit;font-size:14px;background:var(--ink);color:#fff;border:0;border-radius:8px;padding:6px 14px;cursor:pointer}button.copy:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
ul{margin:4px 0;padding-left:20px}.note{font-size:13px;color:var(--mute)}
@media(max-width:760px){.shot{grid-template-columns:1fr}.refs{justify-content:flex-start;max-width:none}}
@media print{body{background:#fff;font-size:12pt}button.copy{display:none}.box,.shot{border-color:#999}pre{background:#fff;color:#000;border:1px solid #999}mark.ph{background:none;border:1px solid #000}main{padding:0}.fmt{break-before:page}}`;

const SCRIPT = `document.addEventListener("click",function(e){var b=e.target.closest("button.copy");if(!b)return;var t=document.getElementById(b.getAttribute("data-for")).textContent;
function done(){var o=b.textContent;b.textContent="Copied";setTimeout(function(){b.textContent=o},1500)}
function fallback(){var a=document.createElement("textarea");a.value=t;a.style.position="fixed";a.style.opacity="0";document.body.appendChild(a);a.select();try{document.execCommand("copy");done()}catch(x){b.textContent="Select the text and copy it"}document.body.removeChild(a)}
if(navigator.clipboard&&window.isSecureContext){navigator.clipboard.writeText(t).then(done,fallback)}else fallback()});`;

/** Returns { html, warnings }. Frame and clip paths resolve against baseDir. Makes no network requests. */
export async function renderGuide(input, { baseDir = process.cwd() } = {}) {
  const g = parseGuide(input);
  const warnings = [];
  let copyId = 0;
  const out = [];
  out.push(`<h1>${esc(g.title)}</h1>`);
  if (g.topic) out.push(`<p class="sub">${esc(g.topic)}</p>`);

  if (g.doFirst.length) {
    out.push(`<section class="box" aria-labelledby="do-first"><h2 id="do-first">Do this first</h2>`);
    for (const d of g.doFirst) {
      out.push(`<p>${withPlaceholders(d.body)}</p>`);
      if (d.copyText) {
        const id = `copy${++copyId}`;
        out.push(`<pre id="${id}">${esc(d.copyText)}</pre><button class="copy" type="button" data-for="${id}">Copy</button>`);
      }
    }
    out.push(`</section>`);
  }
  if (g.clipRules.length) {
    out.push(`<section class="box" aria-labelledby="every-clip"><h2 id="every-clip">Every clip</h2><ul>${g.clipRules.map(r => `<li>${esc(r)}</li>`).join("")}</ul></section>`);
  }

  for (const [i, f] of g.formats.entries()) {
    const meta = [f.reference && `Reference: ${esc(f.reference)}`, seconds(f.lengthSeconds) && `about ${seconds(f.lengthSeconds)}`, f.cta && esc(f.cta)].filter(Boolean).join(" · ");
    out.push(`<section class="fmt" aria-labelledby="fmt${i}"><h2 id="fmt${i}"><span class="tag">F${i + 1}</span>${esc(f.name)}</h2>${meta ? `<p class="meta">${meta}</p>` : ""}${f.intro ? `<p>${esc(f.intro)}</p>` : ""}`);
    for (const s of f.shots) {
      const figures = [];
      for (const c of s.clips) {
        const clip = c.path ? await embedClip(c.path, baseDir, warnings) : null;
        const cap = `<figcaption><span class="cliptag">CLIP</span>${esc(c.caption)}</figcaption>`;
        if (clip?.kind === "video") figures.push(`<figure class="clip"><video src="${clip.src}" autoplay muted loop playsinline aria-label="${esc(c.caption || "Reference clip")}"></video>${cap}</figure>`);
        else if (clip) figures.push(`<figure class="clip"><img src="${clip.src}" alt="${esc(c.caption || "Reference clip")}">${cap}</figure>`);
        else if (c.caption) figures.push(`<figure><p class="noframe">Reference clip not included: ${esc(c.caption)}</p></figure>`);
      }
      for (const fr of s.frames) {
        const src = fr.path ? await embed(fr.path, baseDir, warnings) : null;
        if (src) figures.push(`<figure><img src="${src}" alt="${esc(fr.caption || "Reference frame")}"><figcaption>${esc(fr.caption)}</figcaption></figure>`);
        else if (fr.caption) figures.push(`<figure><p class="noframe">Reference (frame not included): ${esc(fr.caption)}</p></figure>`);
      }
      const say = s.lines.length ? `<ol class="say">${s.lines.map(l => `<li>${withPlaceholders(l)}</li>`).join("")}</ol>` : "Nothing: no talking in this shot.";
      const dur = seconds(s.durationSeconds);
      out.push(`<article class="shot"><div><h3>Shot ${esc(s.code)}${dur ? ` <span class="note">(${dur})</span>` : ""}</h3><dl><dt>Set-up</dt><dd>${esc(s.setup)}</dd><dt>Action</dt><dd>${esc(s.action)}</dd><dt>Say</dt><dd>${say}</dd></dl></div>${figures.length ? `<div class="refs">${figures.join("")}</div>` : ""}</article>`);
    }
    out.push(`</section>`);
  }

  if (g.sendList.length) {
    out.push(`<section class="box" aria-labelledby="send"><h2 id="send">Send me</h2><p>${g.sendList.map(esc).join(" · ")}</p></section>`);
  }
  const html = `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(g.title)}</title><style>${CSS}</style></head><body><main>${out.join("\n")}</main><script>${SCRIPT}</script></body></html>`;
  return { html, warnings };
}
