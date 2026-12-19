// Compatibility settings for the optional first-person controller.
export function playerLight(ir, player, diag) {
  const fl = ir.lights.find((l) => l.flashlight);
  const pf = player?.flashlight;
  if (pf || fl) {
    if (pf?.mount != null && (pf.mount !== 'chest' || pf.light))
      diag('error', 'flashlight-mount', 'player', 'Use mount "chest" with the built-in beam only. Omit mount for a handheld light.');
    if (pf?.bounce != null && (!Number.isFinite(pf.bounce) || pf.bounce < 0 || pf.bounce > 1 ||
        (pf.bounce > 0 && (!pf.shadow || pf.light))))
      diag('error', 'flashlight-bounce', 'player', 'bounce must be 0..1 and requires the built-in shadowed beam.');
    return {
      bounce: pf?.bounce,
      mount: pf?.mount, shadow: pf?.shadow, soft_radius: pf?.softRadius,
      intensity: pf?.intensity ?? fl?.intensity ?? 25, angle: pf?.angle ?? fl?.angle ?? 24, penumbra: pf?.penumbra ?? fl?.penumbra ?? 0.35,
      range: pf?.range ?? fl?.range ?? 10, color: pf?.color ?? fl?.color ?? [1, 0.95, 0.85], on: !!pf?.on,
      // light: the id of a point or spot light (a beam in a viewmodel) that the flashlight switches instead
      light: pf?.light,
    };
  }
}
