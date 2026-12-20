/** @noSelfInFile */
declare module 'threefold/runtime' {
  /** One Model copy, in the InstancedMesh's local coordinates. Colors are sRGB. */
  export interface InstanceState {
    position: vmath.vector3
    rotation: vmath.quaternion
    scale: vmath.vector3
    color: [number, number, number]
    visible: boolean
  }
  export function getInstanceCount(id: string): number
  /** Indices are zero-based. The returned state is a copy. */
  export function getInstance(id: string, index: number): InstanceState
  /** Set any local transform components. Requires instances: 'dynamic' and positive scale. */
  export function setInstanceTransform(id: string, index: number,
    pose: { position?: vmath.vector3; rotation?: vmath.quaternion; scale?: vmath.vector3 }): void
  /** Per-instance multiplier, each sRGB channel in [0, 1]. */
  export function setInstanceColor(id: string, index: number, rgb: [number, number, number]): void
  export function setInstanceVisible(id: string, index: number, visible: boolean): void
  /** A live slot from an InstancedMesh with instances: 'pool'. Keep the returned object itself. */
  export interface InstanceHandle { readonly id: string; readonly index: number }
  export type InstanceEdit = Partial<Omit<InstanceState, 'visible'>>
  /** Returns undefined at capacity. Released slots start from their authored transform and color. */
  export function acquireInstance(id: string, edit?: InstanceEdit): InstanceHandle | undefined
  /** Change an active pool slot, with the same units and sRGB tint as an indexed edit. */
  export function updateInstance(handle: InstanceHandle, edit: InstanceEdit): void
  /** Hide the slot and invalidate the handle, including after that slot is acquired again. */
  export function releaseInstance(handle: InstanceHandle): void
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
