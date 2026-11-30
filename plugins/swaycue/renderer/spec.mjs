const KINDS = ["number", "list", "compare"];

function text(value, path, max) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new Error(`${path} must be text of 1 to ${max} characters`);
  }
  return value;
}

export function parseSpec(input) {
  const spec = typeof input === "string" ? JSON.parse(input) : input;
  const title = text(spec?.title, "title", 80);
  if (!Array.isArray(spec.beats) || spec.beats.length < 3 || spec.beats.length > 5) {
    throw new Error("beats must be a list of 3 to 5 beats");
  }
  const beats = spec.beats.map((beat, i) => {
    const line = text(beat?.line, `beats[${i}].line`, 160);
    const kind = beat.graphic?.kind;
    if (!KINDS.includes(kind)) throw new Error(`beats[${i}].graphic.kind must be ${KINDS.join(", ")}`);
    const values = beat.graphic.values;
    if (!Array.isArray(values) || values.length < 1 || values.length > 4) {
      throw new Error(`beats[${i}].graphic.values must hold 1 to 4 items`);
    }
    return { line, graphic: { kind, values: values.map((v, j) => text(v, `beats[${i}].graphic.values[${j}]`, 40)) } };
  });
  return { title, beats, cta: text(spec.cta, "cta", 100) };
}
