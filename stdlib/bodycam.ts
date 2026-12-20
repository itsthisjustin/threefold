export interface Motion {
  x?: number
  z?: number
  eye?: number
  yaw?: number
  phase?: number
  roll?: number
  angularSpeed?: number
  sway?: number
  swaySpeed?: number
  lift?: number
  liftSpeed?: number
}

// Closed form of a critically damped spring. Keep the same settling time
// across refresh rates, including the first long frame after a hitch.
function spring(x: number, v: number, target: number, w: number, dt: number): LuaMultiReturn<[number, number]> {
  const d = x - target
  const impulse = (v + w * d) * dt
  const decay = Math.exp(-w * dt)
  return $multi(target + (d + impulse) * decay, (v - w * impulse) * decay)
}

// Invert lensUV at the horizontal edge so a resize keeps the requested
// horizontal field of view, even if the display clips a tall window.
function lensScale(aspect: number) {
  return 1.31 / (1 + 0.28 * aspect * aspect / (1 + aspect * aspect))
}

export const overscan = lensScale(16 / 9)

/** Convert horizontal radians to the vertical camera FOV for this framebuffer. */
export function verticalFov(horizontal: number, aspect: number, bodycam: boolean) {
  const ratio = aspect > 0 ? aspect : 16 / 9
  return 2 * Math.atan(Math.tan(horizontal / 2) * (bodycam ? lensScale(ratio) : 1) / ratio)
}

export interface HarnessPose {
  x: number
  z: number
  eye: number
  yaw: number
}

/** Returns enabled, roll (radians), side and vertical offset (metres), shutter seconds.
 * Pass a persistent state per camera. Disable tracking during menus or reduced motion. */
export function updateHarness(s: Motion, g: HarnessPose, dt: number, enabled: boolean, tracking: boolean):
    LuaMultiReturn<[boolean, number, number, number, number]> {
  const dx = g.x - (s.x ?? g.x)
  const dz = g.z - (s.z ?? g.z)
  const distance = Math.sqrt(dx * dx + dz * dz)
  const change = g.yaw - (s.yaw ?? g.yaw)
  const yaw = change - 2 * Math.PI * Math.floor((change + Math.PI) / (2 * Math.PI))
  const rise = g.eye - (s.eye ?? g.eye)
  const track = enabled && tracking && dt > 0 && dt < 0.1 &&
    s.x !== undefined && distance < 0.7 && Math.abs(yaw) < 1.2
  ;[s.x, s.z, s.eye, s.yaw] = [g.x, g.z, g.eye, g.yaw]
  if (!track) {
    s.phase = 0
    s.roll = s.angularSpeed = s.sway = s.swaySpeed = s.lift = s.liftSpeed = 0
    return $multi(enabled, 0, 0, 0, 0)
  }
  const speed = Math.min(distance / dt, 3.5)
  const lateral = (dx * Math.cos(g.yaw) + dz * Math.sin(g.yaw)) / dt
  const turn = Math.max(-3, Math.min(3, yaw / dt))
  const phase = ((s.phase ?? 0) + distance * 4.2) % (2 * Math.PI)
  s.phase = phase
  const step = speed * Math.sin(phase)
  const lean = 0.006 * step - 0.011 * turn - 0.004 * lateral
  const sway = 0.006 * step - 0.006 * turn - 0.007 * lateral
  const bob = -speed * (0.004 + 0.006 * Math.cos(2 * phase))
  ;[s.roll, s.angularSpeed] = spring(s.roll ?? 0, s.angularSpeed ?? 0, lean, 17, dt)
  ;[s.sway, s.swaySpeed] = spring(s.sway ?? 0, s.swaySpeed ?? 0, sway, 21, dt)
  // Absorb the impact of changing stance without moving the collision capsule.
  const offset = Math.max(-0.055, Math.min(0.055, (s.lift ?? 0) - rise))
  ;[s.lift, s.liftSpeed] = spring(offset, s.liftSpeed ?? 0, bob, 27, dt)
  return $multi(enabled, s.roll, s.sway, s.lift, 1 / 100)
}
