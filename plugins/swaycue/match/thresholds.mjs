/** Starting thresholds for the reference match check. Tune on real references. */
export const THRESHOLDS = {
  resolution: { width: 1080, height: 1920 },
  fps: { maxDiff: 0.5 },
  /** Floor = max(floorKbps, min(minRatio x reference, capKbps)): a 6 Mbps render or 4.5 Mbps upload passes even against very high-bitrate references. */
  bitrate: { floorKbps: 3500, minRatio: 0.8, capKbps: 4000 },
  loudness: { maxDiffLu: 1 },
  shotsPer10s: { withinPct: 25 },
  medianShot: { withinPct: 20 },
  motionEnergy: { withinPct: 25 },
  brightness: { maxDiff: 0.06 },
  contrast: { maxDiff: 0.06 },
  palette: { maxDistance: 0.25 },
  busyness: { withinPct: 25 },
  duration: { withinPct: 20 },
  /** When the reference value is 0, "within N %" means the output must be at most this. */
  zeroEpsilon: 0.01,
};
