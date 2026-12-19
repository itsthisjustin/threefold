/** Multiply both signed axes by this gain to keep their direction. Dead zone
 * is a fraction of full deflection. Exponents below 1 boost small movements. */
export function radialGain(x: number, y: number, deadZone = .15, exponent = 1): number {
  const length = Math.sqrt(x * x + y * y);
  if (length <= deadZone || length === 0 || deadZone >= 1) return 0;
  const response = Math.min(1, (length - deadZone) / (1 - deadZone));
  return response ** exponent / length;
}
