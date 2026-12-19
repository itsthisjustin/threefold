export interface Point3 { x: number; y: number; z: number }
export interface Lens {
  eye: Point3
  target: Point3
  fov?: number
  ortho?: number
}

function unit(x: number, y: number, z: number): Point3 {
  const length = Math.sqrt(x*x + y*y + z*z)
  if (!(length > 0 && length < Infinity)) throw new Error('Invalid camera direction')
  return { x: x/length, y: y/length, z: z/length }
}
function cross(a: Point3, b: Point3): Point3 {
  return { x: a.y*b.z - a.z*b.y, y: a.z*b.x - a.x*b.z, z: a.x*b.y - a.y*b.x }
}
function dot(a: Point3, b: Point3): number {
  return a.x*b.x + a.y*b.y + a.z*b.z
}
function offset(origin: Point3, right: Point3, up: Point3, x: number, y: number) {
  return {
    x: origin.x + right.x*x + up.x*y,
    y: origin.y + right.y*x + up.y*y,
    z: origin.z + right.z*x + up.z*y,
  }
}

/** Snapshot the renderer's world-space basis once per camera pose.
 * Use the active viewport's width/height, before any lens distortion. */
export function pickingFrame(camera: Lens, aspect: number) {
  const eye = camera.eye, at = camera.target
  const origin = { x: eye.x, y: eye.y, z: eye.z }
  const forward = unit(at.x-eye.x, at.y-eye.y, at.z-eye.z)
  // Same pole fallback as preview.render_script.
  const side = cross(forward, Math.abs(forward.y) > .999 ? {x:0,y:0,z:-1} : {x:0,y:1,z:0})
  const right = unit(side.x, side.y, side.z)
  const up = cross(right, forward)
  const ortho = camera.ortho !== undefined
  const fov = camera.fov ?? 50 * Math.PI / 180
  const height = camera.ortho ?? 2 * Math.tan(fov/2)
  if (!(aspect > 0 && aspect < Infinity && height > 0 && height < Infinity &&
      (ortho || (fov > 0 && fov < Math.PI)))) throw new Error('Invalid camera lens')
  return { origin, forward, right, up, ortho, height, width: height*aspect }
}
export type PickingFrame = ReturnType<typeof pickingFrame>

/** Normalized screen coordinates, (0,0) bottom left. Distance along the ray is in metres. */
export function screenRay(frame: PickingFrame, u: number, v: number) {
  const x = (u-.5)*frame.width, y = (v-.5)*frame.height
  const p = offset(frame.ortho ? frame.origin : frame.forward, frame.right, frame.up, x, y)
  return frame.ortho
    ? { origin: p, direction: frame.forward }
    : { origin: frame.origin, direction: unit(p.x,p.y,p.z) }
}

/** Inverse of projectPoint. Depth is measured along the camera's forward
 * axis, so points at a common depth lie on a plane facing the camera. */
export function screenPoint(frame: PickingFrame, u: number, v: number, depth: number) {
  if (!(depth > 0 && depth < Infinity)) throw new Error('Expected a positive screen depth')
  const scale = frame.ortho ? 1 : depth
  const center = {
    x: frame.origin.x + frame.forward.x * depth,
    y: frame.origin.y + frame.forward.y * depth,
    z: frame.origin.z + frame.forward.z * depth,
  }
  return offset(center, frame.right, frame.up, (u-.5)*frame.width*scale, (v-.5)*frame.height*scale)
}

/** Return unclamped screen coordinates and axial depth. Reject points on or behind the eye plane. */
export function projectPoint(frame: PickingFrame, point: Point3) {
  const delta = { x: point.x-frame.origin.x, y: point.y-frame.origin.y, z: point.z-frame.origin.z }
  const depth = dot(delta, frame.forward)
  if (depth <= 0) return undefined
  const scale = frame.ortho ? 1 : depth
  return { u: .5 + dot(delta, frame.right)/(frame.width*scale),
    v: .5 + dot(delta, frame.up)/(frame.height*scale), depth }
}
