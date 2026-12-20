/// <reference path="./presentation.d.ts" />
/** @noSelfInFile */
// The ThreeFold script API: what a gameplay script needs beyond plain Defold.
// Scripts are TypeScript, compiled to Lua at build time and run natively in
// Defold. Everything in the Defold API (go, vmath, physics, msg, sound, ...)
// is available as usual; this module adds the conventions that make a game
// verifiable: objects by id, events, published state, persistence, reset.
//
//   import { defineScript, emit } from 'threefold/runtime';
//   export default defineScript<{ angle: number }, { open: boolean }>({
//     init(self) { self.state.open = false; },
//     onUse(self) { self.state.open = !self.state.open; emit(self, self.state.open ? 'opened' : 'closed'); return 'toggled'; },
//   });
//
// Attach a script to an object in the Three.js scene:
//   meta(obj, { id: 'lamp', script: './scripts/lamp.ts', props: { color: [1, 0.8, 0.6] } })

declare module 'threefold/runtime' {
  /** The interaction box the compiler made for an object (its own space). */
  export interface Target { center: [number, number, number]; size: [number, number, number]; rotation: [number, number, number, number] }

  /** One scripted object at run time. */
  export interface Obj<P = any, S = any> {
    /** Stable id from the Three.js scene. */
    readonly id: string;
    /** Original factory object id on a runtime copy. */
    readonly template?: string;
    /** Its Defold game object (use with go.get_position(self.go), go.animate(self.go, ...)). */
    readonly go: hash;
    /** The `props` given in the scene. */
    readonly props: P;
    /** Published state: tours assert on it (`objects: { id: { field: value } }`), the trace records it,
     * and the fields the script lists in `persist` are saved. Plain values only. */
    state: S;
    /** Everything the compiler knows about the object (target box, parent, zone, anchors, custom). */
    readonly meta: { target?: Target; parent?: string; zone?: string; persistent?: boolean; anchors?: any; custom?: any; [k: string]: any };
    /** Position and rotation in the scene, relative to its parent (where reset puts it back). */
    readonly base_pos: vmath.vector3;
    readonly base_rot: vmath.quaternion;
    /** Set while the object is on its way somewhere: `settle` and `use` wait for it. */
    moving: boolean;
    /** Set while the player is in the way: `settle` reports it instead of waiting. */
    blocked: boolean;
    /** Disabled objects can't be used or picked (set with setEnabled). */
    readonly disabled: boolean;
  }

  /** What `use` reports back to the player and to tours (`expect: { result }`). */
  export type UseResult = string | { result: string; [k: string]: any };

  /** Authored marker or natural completion of a scene clip. Time is in clip seconds. */
  export type AnimationEvent =
    | { readonly type: 'animation_event'; readonly clip: string; readonly event: string; readonly time: number; readonly reversed: boolean }
    | { readonly type: 'animation_finished'; readonly clip: string; readonly time: number; readonly reversed: boolean };

  /** @noSelf */
  export interface Script<P = any, S = any> {
    /** State fields saved when the object is `persistent` and restored at load. */
    persist?: (keyof S & string)[];
    /** Can win a pick through its parent. An enclosing container with
     * state.open === false or moving === true prevents picking contents. */
    reachInside?: boolean;
    /** Set up state. Runs at start and again after a reset; emit no events here. */
    init?(self: Obj<P, S>): void;
    /** A spawned copy is leaving the scene through destroyObject or a reset. Release its resources here. */
    onDestroy?(self: Obj<P, S>): void;
    /** All saved fields have been restored. Rebuild derived state and visuals here. */
    onLoad?(self: Obj<P, S>): void;
    /** Every frame (dt in game seconds; fixed under record/replay). */
    update?(self: Obj<P, S>, dt: number): void;
    /** Delivered to enabled listeners after poses have been applied, before update.
     * Filter by clip. Seeking and stopping do not emit events. */
    onAnimation?(self: Obj<P, S>, event: AnimationEvent): void;
    /** The player pressed use while aiming at it (or a tour's `interact`). */
    onUse?(self: Obj<P, S>): UseResult | void;
    /** A message from another script (send), the game or the verification bridge; what it
     * returns goes back to the sender (send's result). */
    onMessage?(self: Obj<P, S>, message: string, data: any, from: string | undefined): any;
    /** Defold input (game.input_binding actions; actionId undefined for pointer movement),
     * delivered to every script that has this hook. */
    onInput?(self: Obj<P, S>, actionId: hash | undefined, action: InputAction): void;
    /** Called when capture changes whether this script receives inputs.
     * Clear held keys on loss. Change focus from outside this callback. */
    onInputFocus?(self: Obj<P, S>, active: boolean): void;
    /** Defold window events for enabled scripts, independent of input capture.
     * The host registers a single window listener if any script uses this hook. */
    onWindow?(self: Obj<P, S>, event: number, data: { width?: number; height?: number }): void;
    /** Defold messages to the object's game object (physics contacts and the like), for
     * game objects that carry /threefold/runtime/relay.script (the player and scripted spawnables do). */
    onDefoldMessage?(self: Obj<P, S>, messageId: hash, message: any): void;
  }

  /** What Defold passes to on_input. */
  export type InputAction = go.input_message;

  /** Declare a script (typing helper; returns its argument). */
  export function defineScript<P = any, S = any>(script: Script<P, S>): Script<P, S>;
  /** Record an event: tours assert on events (`events`, `counts`, `expect`), the log carries t and seq. */
  export function emit(self: Obj, type: string, data?: { [k: string]: any }): void;
  /** Write each persistent object's listed fields. Avoid calling in init, which runs before loading. */
  export function save(): void;
  /** Another scripted object, by id. */
  export function object<P = any, S = any>(id: string): Obj<P, S> | undefined;
  /** Every scripted object. */
  export function objects(): Obj[];
  /** Pose in the parent's space, or world space with no parent. */
  export interface SpawnOptions<P> {
    position?: vmath.vector3;
    rotation?: vmath.quaternion;
    parent?: string;
    /** Override individual defaults. Each copy receives its own props and script state. */
    props?: Partial<P>;
  }
  /** Create a new object from an authored spawnable. Starts at the origin facing +Z by default. */
  export function spawnObject<P = any, S = any>(template: string, id: string, options?: SpawnOptions<P>): Obj<P, S>;
  /** Copy a spawnable or a live copy's pose, parent and props. Runs init with fresh state. */
  export function cloneObject<P = any, S = any>(source: Obj<P, S> | string, id: string, options?: SpawnOptions<P>): Obj<P, S>;
  /** Attach a spawned object to another object, or detach it by omitting parent. Keeps its world pose by default. */
  export function reparentObject(copy: Obj | string, parent?: string, keepWorld?: boolean): void;
  /** Remove a runtime object and its spawned children. Ids are reusable. */
  export function destroyObject(copy: Obj | string): void;
  /** Call another object's onMessage (synchronously); returns what it returns. */
  export function send(id: string, message: string, data?: any, from?: Obj): any;
  /** Send subsequent input exclusively to an enabled script with onInput.
   * Omit owner to resume broadcasting. Disabling the owner or resetting releases it. */
  export function captureInput(owner?: Obj): void;
  /** Current exclusive input owner, or undefined during broadcast. */
  export function inputFocus(): Obj | undefined;
  /** Show or hide an object; a disabled object can't be used or picked. */
  export function setEnabled(self: Obj, enabled: boolean): void;
  /** Signed distance (m) between the object's interaction box, placed at the given local pose,
   * and the player's capsule: negative when they overlap. undefined without a player or a box. */
  export function playerClearance(self: Obj, pos: vmath.vector3, rot: vmath.quaternion): number | undefined;
  /** The interactive object a ray from `from` to `to` reaches, as the player's crosshair does:
   * static world geometry blocks it, and a `reachInside` object (an item) is reached only
   * through the object it sits in. fraction: where along the ray (0..1). */
  export function pick(from: vmath.vector3, to: vmath.vector3): { id: string; fraction: number } | undefined;
  /** Everything a ray hits (world and interaction boxes), nearest first: to report what a
   * failed use hit instead. */
  export function rayHits(from: vmath.vector3, to: vmath.vector3): { id: string; group: string; fraction: number }[];
  /** Use an object by id, as pressing use on it does: calls its onUse, returns the result
   * ({ ok, object, result, ... }, or { ok: false, error }). */
  export function useObject(id: string): { ok: boolean; [k: string]: any };
  /** Where to aim to use an object from `eye`: the centre of its interaction box's face
   * turned towards the eye that the eye can see. */
  export function aimPoint(id: string, eye: vmath.vector3): vmath.vector3 | undefined;
  /** The first-person pose the camera follows, the flashlight is held at and tours read
   * (the standard player publishes it every frame). yaw/pitch in radians; position = feet. */
  export function publishPlayer(pose: { position: vmath.vector3; yaw: number; pitch: number; eyeHeight: number; radius: number; height: number }): void;
  /** The scene's flashlight (export const player = { flashlight }): on or off. */
  export function setFlashlight(on: boolean): void;
  export function flashlight(): boolean;
  /** Game seconds since start. */
  export function clock(): number;
  /** Play a Three.js animation clip by name (root.animations, sampled at build time).
   * loop: default false (autoplay clips loop); emits "animation_finished" { clip } at the end
   * (at the start, with reversed: true, when played backwards).
   * speed: default 1; negative plays it backwards, from the end unless `from` is given.
   * Named clip events (rig.bake(..., { events })) emit "animation_event" { clip, event, time }
   * when playback crosses them, in either direction; seeking emits nothing. */
  export function playAnimation(name: string, opts?: { loop?: boolean; speed?: number; from?: number }): void;
  export function stopAnimation(name: string): void;
  /** Put a clip at an exact time; paused unless keepPlaying. */
  export function seekAnimation(name: string, time: number, keepPlaying?: boolean): void;
  /** Play a sound emitter by id (sound() in threefold/authoring); restarts it if playing.
   * Emits "sound_started" { sound }, and "sound_finished" when a non-looping one ends. */
  export function playSound(id: string, opts?: { volume?: number; speed?: number }): void;
  /** Set linear volume (0..1) without restarting the sound. Reset restores the authored level. */
  export function setSoundVolume(id: string, volume: number): void;
  /** Pause an active emitter. Pass false to resume at its current position. */
  export function pauseSound(id: string, paused?: boolean): void;
  export function stopSound(id: string): void;
  /** Current time of a clip (seconds), undefined if it never played. */
  export function animationTime(name: string): number | undefined;
  /** Set a morph target weight (Three.js morphTargetInfluences) on a mesh: target is its name or 0-based index. */
  export function setMorph(mesh: string, target: string | number, weight: number): void;
  /** A morph target weight. */
  export function getMorph(mesh: string, target: string | number): number;
  /** Change a point light by its id (light(pos, color, intensity, range, { id })): intensity in
   * candela as authored, color linear [r, g, b]. Reset does not restore it: set it in init. */
  export function setLight(id: string, intensity?: number, color?: [number, number, number]): void;
  export function getLight(id: string): { intensity: number; color: [number, number, number] };
  /** The object's mesh components (one per material batch), for go.set(url, 'emissive' | 'base_color', ...). */
  export function meshes(self: Obj): { url: url; material: string }[];
  /**
   * Set a uniform of a translated ShaderMaterial (Three.js `material.uniforms[name].value`).
   * `target`: an object (or its id), whose own meshes are set, or a material id (every mesh
   * using that material). Numbers, booleans, vectors and matrices as in Three.js; an array
   * uniform takes a list from element 0, or one element at `index` (0-based). Returns the
   * number of meshes set; throws when nothing has that uniform.
   */
  export function setUniform(target: string | Obj, name: string,
    value: number | boolean | vmath.vector3 | vmath.vector4 | vmath.matrix4 | number[] | (number | vmath.vector3 | vmath.vector4 | vmath.matrix4)[],
    index?: number): number;
  /** The published player pose (publishPlayer): feet position (world), yaw and pitch in
   * degrees; undefined in scenes without a player. */
  export function player(): { position: vmath.vector3; yaw: number; pitch: number; eye: vmath.vector3; direction: vmath.vector3 } | undefined;
}
