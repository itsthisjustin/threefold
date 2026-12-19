// First-person lighting policy. Called by the optional player bridge after pose updates.
import { getLight, setLight, type Spotlight } from 'threefold/runtime'

interface Lamp extends Omit<Spotlight, 'direction' | 'position'> {
  mount?: 'chest'
  light?: string
  emitter?: vmath.vector3
  soft_radius?: number
}
interface Pose { eye: vmath.vector3; dir: vmath.vector3; yaw: number }
let full: number | undefined
let last: boolean | undefined

export default function beam(lamp: Lamp, on: boolean, pose?: Pose, rotation?: vmath.quaternion): Spotlight | undefined {
  if (lamp.light) {
    if (last !== on) {
      full ??= getLight(lamp.light).intensity
      setLight(lamp.light, on ? full : 0)
      last = on
    }
    return
  }
  if (!pose || !on) return
  const { eye, dir, yaw } = pose
  let position: vmath.vector3
  let direction = dir
  if (lamp.mount === 'chest') {
    position = eye.sub(vmath.vector3(0, .30, 0))
    direction = vmath.vector3(dir.x, dir.y * .82 + .03, dir.z)
  } else if (lamp.emitter && rotation) {
    position = eye.add(vmath.rotate(rotation, lamp.emitter))
  } else {
    position = eye.add(vmath.vector3(math.cos(yaw) * .18, -.12, -math.sin(yaw) * .18))
  }
  return { ...lamp, position, direction, softRadius: lamp.soft_radius }
}
