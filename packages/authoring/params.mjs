// Used by scene authoring, the CLI and Studio links.
export function parseParameters(schema = {}, sets = {}) {
  if (!sets || typeof sets !== 'object' || Array.isArray(sets))
    throw new TypeError('Expected an object of parameter values');
  const out = Object.fromEntries(Object.entries(schema).map(([k, s]) => [k, s.default]));
  for (const [k, raw] of Object.entries(sets)) {
    const s = schema[k];
    if (!Object.hasOwn(schema, k)) throw new TypeError(`unknown parameter '${k}'. Known: ${Object.keys(schema).join(', ') || '(none)'}`);
    // A recipe carries JSON values. Don't turn null, [] or false into a valid seed or physical dimension.
    if (!['number', 'string', 'boolean'].includes(typeof raw))
      throw new TypeError('Expected a scalar for ' + k);
    let v = raw;
    if (s.type === 'integer' || s.type === 'number') {
      if (typeof raw === 'boolean' || typeof raw === 'string' && !raw.trim())
        throw new TypeError('Expected a ' + s.type + ' for ' + k);
      v = Number(raw);
      if (!Number.isFinite(v) || (s.type === 'integer' && !Number.isInteger(v))) throw new TypeError(`parameter ${k}: expected ${s.type}, got '${raw}'`);
      if (s.min !== undefined && v < s.min) throw new TypeError(`parameter ${k}: ${v} is below the minimum ${s.min}`);
      if (s.max !== undefined && v > s.max) throw new TypeError(`parameter ${k}: ${v} is above the maximum ${s.max}`);
    } else if (s.type === 'boolean') {
      if (!['true', 'false', '1', '0'].includes(String(raw))) throw new TypeError('Expected a boolean for ' + k);
      v = String(raw) === 'true' || String(raw) === '1';
    } else if (s.type === 'string' && typeof v !== 'string') {
      throw new TypeError('Expected a string for ' + k);
    } else if (s.values && !s.values.includes(v)) throw new TypeError(`parameter ${k}: '${v}' is not one of ${s.values.join(', ')}`);
    out[k] = v;
  }
  return out;
}
