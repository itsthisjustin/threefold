/** @noSelfInFile */
declare module 'threefold/runtime' {
  /** World-space camera. Vertical fov in radians, ortho is the vertical span in metres. */
  export interface Camera {
    eye: vmath.vector3
    target: vmath.vector3
    fov?: number
    ortho?: number
    near?: number
    far?: number
    exposure?: number
    viewmodel?: boolean
  }
  /** One dynamic spotlight in addition to the authored light grid. Half-angle in degrees. */
  export interface Spotlight {
    position: vmath.vector3
    direction: vmath.vector3
    intensity?: number
    range?: number
    angle?: number
    penumbra?: number
    color?: [number, number, number]
    shadow?: boolean
    softRadius?: number
    bounce?: number
  }
  /** Call without a camera to release control to the scene. */
  export function setCamera(camera?: Camera): void
  /** Call without a light to switch off the dynamic spotlight. */
  export function setSpotlight(light?: Spotlight): void
}
