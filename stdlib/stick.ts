/** Multiply both signed axes by this gain to keep their direction. Dead zone
 * is a fraction of full deflection. Exponents below 1 boost small movements. */
export function radialGain(x: number, y: number, deadZone = .15, exponent = 1): number {
  const length = Math.sqrt(x * x + y * y);
  if (length <= deadZone || length === 0 || deadZone >= 1) return 0;
  const response = Math.min(1, (length - deadZone) / (1 - deadZone));
  return response ** exponent / length;
}

/** Combine Defold's directional actions into a signed vector for one
 * update. Feed each onInput value to push, then read once in update.
 * A missing sample is zero, even when removal sent no release event. */
export function stickInput<K>(left: K, right: K, down?: K, up?: K) {
  let l = 0, r = 0, d = 0, u = 0;
  function clear() { l = r = d = u = 0; }
  return {
    push(key: K | undefined, value = 0) {
      if (key === undefined) return false;
      if (key === left) l = value;
      else if (key === right) r = value;
      else if (key === down) d = value;
      else if (key === up) u = value;
      else return false;
      return true;
    },
    read(deadZone = .08, exponent = 1) {
      const x = r - l, y = u - d;
      clear();
      const gain = radialGain(x, y, deadZone, exponent);
      return { x: x * gain, y: y * gain };
    },
    clear,
  };
}
