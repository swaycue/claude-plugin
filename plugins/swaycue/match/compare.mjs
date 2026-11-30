import { THRESHOLDS } from "./thresholds.mjs";

const num = v => typeof v === "number" && Number.isFinite(v);
const f = (v, d = 2) => (num(v) ? Number(v.toFixed(d)).toString() : "n/a");

/** |out - ref| <= pct% of |ref|; a zero reference needs out <= eps. */
function within(ref, out, pct, eps) {
  return ref === 0 ? Math.abs(out) <= eps : Math.abs(out - ref) <= (pct / 100) * Math.abs(ref);
}

/** Compares a render's Measure with the reference's (possibly partial) one. */
export function compareMeasures(ref, out, { lengthSecondsMin, lengthSecondsMax } = {}, thresholds = THRESHOLDS) {
  const t = thresholds;
  ref = ref ?? {};
  const checks = [];
  const add = (area, key, r, o, test) => {
    if (!num(r) || !num(o)) {
      checks.push({ area, key, ref: num(r) ? r : null, out: num(o) ? o : null, status: "not_measured", hint: "" });
      return;
    }
    const hint = test(r, o);
    checks.push({ area, key, ref: r, out: o, status: hint === null ? "pass" : "fail", hint: hint ?? "" });
  };
  const pctCheck = (area, key, rk, th, higher, lower, label) => add(area, key, ref[rk], out[rk], (r, o) =>
    within(r, o, th.withinPct, t.zeroEpsilon) ? null : `${o > r ? higher : lower}: ${f(o)} ${label} vs ${f(r)}`);
  const diffCheck = (area, key, rk, th, higher, lower, label) => add(area, key, ref[rk], out[rk], (r, o) =>
    Math.abs(o - r) <= th.maxDiff ? null : `${o > r ? higher : lower}: ${f(o, 3)} ${label} vs ${f(r, 3)}`);

  // Resolution and the bitrate floor are fixed targets, checked from the output whenever it has the values.
  if (!num(out.width) || !num(out.height)) {
    checks.push({ area: "technical", key: "resolution", ref: null, out: null, status: "not_measured", hint: "" });
  } else {
    const ok = out.width === t.resolution.width && out.height === t.resolution.height;
    checks.push({ area: "technical", key: "resolution", ref: num(ref.width) && num(ref.height) ? ref.width * ref.height : null,
      out: out.width * out.height, status: ok ? "pass" : "fail",
      hint: ok ? "" : `render at ${t.resolution.width}x${t.resolution.height}, not ${out.width}x${out.height}` });
  }

  add("technical", "fps", ref.fps, out.fps, (r, o) =>
    Math.abs(o - r) <= t.fps.maxDiff ? null : `render at ${f(r)} fps, not ${f(o)}`);
  if (!num(out.bitrateKbps)) {
    checks.push({ area: "technical", key: "bitrate", ref: num(ref.bitrateKbps) ? ref.bitrateKbps : null, out: null, status: "not_measured", hint: "" });
  } else {
    const floor = Math.max(t.bitrate.floorKbps, num(ref.bitrateKbps) ? Math.min(t.bitrate.minRatio * ref.bitrateKbps, t.bitrate.capKbps) : 0);
    const ok = out.bitrateKbps >= floor;
    checks.push({ area: "technical", key: "bitrate", ref: num(ref.bitrateKbps) ? ref.bitrateKbps : null, out: out.bitrateKbps,
      status: ok ? "pass" : "fail", hint: ok ? "" : `raise the bitrate: ${f(out.bitrateKbps, 0)} kbps vs at least ${f(floor, 0)}` });
  }
  if (num(ref.loudnessLufs) && !num(out.loudnessLufs)) {
    checks.push({ area: "technical", key: "loudness", ref: ref.loudnessLufs, out: null, status: "fail", hint: "no audio found in the render" });
  } else {
    add("technical", "loudness", ref.loudnessLufs, out.loudnessLufs, (r, o) =>
      Math.abs(o - r) <= t.loudness.maxDiffLu ? null : `${o > r ? "lower" : "raise"} the audio level: ${f(o, 1)} LUFS vs ${f(r, 1)}`);
  }

  pctCheck("motion", "shotsPer10s", "shotsPer10s", t.shotsPer10s, "cut slower", "cut faster", "shots/10s");
  add("motion", "medianShot", ref.medianShotSeconds, out.medianShotSeconds, (r, o) =>
    within(r, o, t.medianShot.withinPct, t.zeroEpsilon) ? null : `${o > r ? "shorten" : "lengthen"} the typical shot: ${f(o)} s vs ${f(r)} s`);
  pctCheck("motion", "motionEnergy", "motionEnergy", t.motionEnergy, "calm the movement", "add more movement", "motion");

  diffCheck("look", "brightness", "brightness", t.brightness, "darken the picture", "brighten the picture", "brightness");
  diffCheck("look", "contrast", "contrast", t.contrast, "soften the contrast", "raise the contrast", "contrast");
  if (Array.isArray(ref.palette) && ref.palette.length === 24 && Array.isArray(out.palette) && out.palette.length === 24) {
    const dist = ref.palette.reduce((s, r, i) => s + Math.abs(out.palette[i] - r), 0) / 2;
    checks.push({ area: "look", key: "palette", ref: 0, out: dist, status: dist <= t.palette.maxDistance ? "pass" : "fail",
      hint: dist <= t.palette.maxDistance ? "" : `move the colours toward the reference: distance ${f(dist, 3)} vs at most ${t.palette.maxDistance}` });
  } else {
    checks.push({ area: "look", key: "palette", ref: null, out: null, status: "not_measured", hint: "" });
  }
  pctCheck("look", "busyness", "busyness", t.busyness, "simplify the frame", "add more detail", "detail");

  const hasMin = num(lengthSecondsMin);
  const hasMax = num(lengthSecondsMax);
  if (hasMin || hasMax) {
    if (!num(out.durationSeconds)) {
      checks.push({ area: "structure", key: "duration", ref: null, out: null, status: "not_measured", hint: "" });
    } else {
      const o = out.durationSeconds;
      const tooLong = hasMax && o > lengthSecondsMax;
      const tooShort = hasMin && o < lengthSecondsMin;
      const range = hasMin && hasMax ? `${lengthSecondsMin}-${lengthSecondsMax} s` : hasMin ? `at least ${lengthSecondsMin} s` : `at most ${lengthSecondsMax} s`;
      const ok = !tooLong && !tooShort;
      checks.push({ area: "structure", key: "duration", ref: num(ref.durationSeconds) ? ref.durationSeconds : null, out: o,
        status: ok ? "pass" : "fail",
        hint: ok ? "" : `${tooLong ? "trim" : "extend"} the video: ${f(o, 1)} s vs ${range}`,
      });
    }
  } else {
    add("structure", "duration", ref.durationSeconds, out.durationSeconds, (r, o) =>
      within(r, o, t.duration.withinPct, t.zeroEpsilon) ? null : `${o > r ? "trim" : "extend"} the video: ${f(o, 1)} s vs ${f(r, 1)} s`);
  }

  return {
    pass: checks.every(c => c.status !== "fail"),
    partial: checks.some(c => c.status === "not_measured"),
    checks,
  };
}
