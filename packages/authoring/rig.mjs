// Rigid joints and baked animation.
//
// A rig is an ordinary Three.js hierarchy of named groups (joints): the
// compiler already preserves parent-child transforms, pivots and stable ids,
// and batches only geometry that shares a joint. `rig()` adds the two things
// a rig needs on top of plain groups:
//
//   - named joints with stable ids (`rig.joint('body')` -> a group with
//     `userData.threefold.id`), so scripts, tours and attachments can address
//     them;
//   - `rig.bake(name, duration, update, opts)`, which evaluates an update
//     function offline and turns it into an AnimationClip of position,
//     quaternion and scale tracks — the same sampled-track path as imported
//     clips, played natively by the runtime.
//
//   const rig = threefold.rig({ id: 'drone' });
//   const body = rig.joint('body');
//   const cam = rig.joint('camera_mount', { parent: body, position: [0, -0.12, 0.2] });
//   rig.bake('idle', 2, (t) => { body.position.y = Math.sin(t * Math.PI) * 0.03; });
//   return rig.root;
//
// The update function runs at build time only (like the spec's offline
// sampling); reactive gameplay stays in scripts.
import * as THREE from 'three';
import { meta } from './index.mjs';

const EULER_ORDER = 'XYZ';

export function rig(opts = {}) {
  const root = new THREE.Group();
  root.name = opts.id || 'rig';
  if (opts.id) meta(root, { id: opts.id });
  const joints = new Map();
  const clips = [];

  const joint = (name, o = {}) => {
    const g = new THREE.Group();
    g.name = name;
    if (o.position) g.position.fromArray(o.position);
    if (o.rotation) g.rotation.fromArray(o.rotation);
    g.userData.threefold = { ...(g.userData.threefold || {}), id: o.id || `${(opts.id || 'rig').replace(/[^A-Za-z0-9_-]/g, '_')}_${name}`.replace(/[^A-Za-z0-9_-]/g, '_'), ...(o.meta || {}) };
    const parent = o.parent || root;
    parent.add(g);
    joints.set(name, g);
    return g;
  };

  /**
   * Sample `update(t, u)` over [0, duration] (u = t / duration) into an
   * AnimationClip whose tracks name joints by their Three.js name (what
   * PropertyBinding resolves). Every joint starts each clip at the rest pose
   * (the pose authored before any bake), so clips don't leak into each other.
   *
   * Only channels that leave the rest pose become tracks (beyond `tolerance`:
   * metres, radians, scale units): a joint the clip doesn't move stays static,
   * so its geometry keeps batching with its parent's.
   *
   * opts:
   *   rate       samples per second (default 30; the runtime plays at the
   *              compiler's rate and interpolates)
   *   loop       true (default) checks that the last pose meets the first;
   *              a jump is reported as a warning when the source is compiled
   *   events     [{ time, name }]: the runtime emits `animation_event`
   *              { clip, event } when playback crosses the time
   *   tolerance  default 1e-5
   */
  const bake = (name, duration, update, o = {}) => {
    if (!(duration > 0) || !Number.isFinite(duration)) throw new Error(`THREEFOLD_SCHEMA_ERROR\nrig.bake('${name}'): duration must be a positive number of seconds, got ${duration}`);
    if (clips.some((c) => c.name === name)) throw new Error(`THREEFOLD_SCHEMA_ERROR\nrig.bake('${name}'): a clip with this name exists already`);
    const rate = o.rate || 30, tol = o.tolerance ?? 1e-5, loop = o.loop !== false;
    const steps = Math.max(2, Math.round(duration * rate));
    const times = [];
    const channels = new Map(); // joint name -> { pos, quat, scale }
    // the authored pose is the scene's rest pose: every clip starts from it, and it is put back after sampling
    const rest = [...joints.values()].map((g) => [g, g.position.clone(), g.quaternion.clone(), g.scale.clone()]);
    const toRest = () => { for (const [g, p, q, sc] of rest) { g.position.copy(p); g.quaternion.copy(q); g.scale.copy(sc); } };
    toRest();
    try {
      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * duration;
        times.push(t);
        update(t, i / steps);
        for (const [jname, g] of joints) {
          const v = [...g.position.toArray(), ...g.quaternion.toArray(), ...g.scale.toArray()];
          if (!v.every(Number.isFinite)) throw new Error(`THREEFOLD_SCHEMA_ERROR\nrig.bake('${name}'): joint '${jname}' has a non-finite transform at t = ${t.toFixed(3)} s (${v.map((x) => +x.toFixed(4)).join(', ')})`);
          const ch = channels.get(jname) || { pos: [], quat: [], scale: [] };
          ch.pos.push(g.position.x, g.position.y, g.position.z);
          // keep quaternions on one hemisphere so interpolation takes the short way
          const q = g.quaternion, prev = ch.quat.length ? ch.quat.slice(-4) : null;
          const flip = prev && prev[0] * q.x + prev[1] * q.y + prev[2] * q.z + prev[3] * q.w < 0 ? -1 : 1;
          ch.quat.push(q.x * flip, q.y * flip, q.z * flip, q.w * flip);
          ch.scale.push(g.scale.x, g.scale.y, g.scale.z);
          channels.set(jname, ch);
        }
      }
    } finally {
      // also when update() or the validation throws: the next clip and the scene see the rest pose
      toRest();
      root.updateMatrixWorld(true);
    }
    const restOf = new Map(rest.map(([g, p, q, sc]) => [g.name, { p, q, sc }]));
    const posOff = (a, r) => { for (let i = 0; i < a.length; i += 3) if (Math.hypot(a[i] - r.x, a[i + 1] - r.y, a[i + 2] - r.z) > tol) return true; return false; };
    const angle = (a, i, r) => 2 * Math.acos(Math.min(1, Math.abs(a[i] * r.x + a[i + 1] * r.y + a[i + 2] * r.z + a[i + 3] * r.w)));
    const rotOff = (a, r) => { for (let i = 0; i < a.length; i += 4) if (angle(a, i, r) > tol) return true; return false; };
    const tracks = [], warnings = [];
    for (const [jname, ch] of channels) {
      const r = restOf.get(jname);
      const moves = { pos: posOff(ch.pos, r.p), rot: rotOff(ch.quat, r.q), scale: posOff(ch.scale, r.sc) };
      if (moves.pos) tracks.push(new THREE.VectorKeyframeTrack(`${jname}.position`, times, ch.pos));
      if (moves.rot) tracks.push(new THREE.QuaternionKeyframeTrack(`${jname}.quaternion`, times, ch.quat));
      if (moves.scale) tracks.push(new THREE.VectorKeyframeTrack(`${jname}.scale`, times, ch.scale));
      if (loop && (moves.pos || moves.rot || moves.scale)) {
        const n = times.length - 1, P = ch.pos, Q = ch.quat, S = ch.scale;
        const dp = Math.hypot(P[n * 3] - P[0], P[n * 3 + 1] - P[1], P[n * 3 + 2] - P[2]);
        const dq = angle(Q, n * 4, { x: Q[0], y: Q[1], z: Q[2], w: Q[3] });
        const ds = Math.hypot(S[n * 3] - S[0], S[n * 3 + 1] - S[1], S[n * 3 + 2] - S[2]);
        if (dp > 1e-4 || dq > 1e-3 || ds > 1e-4) warnings.push(`clip '${name}' loops but joint '${jname}' ends ${dp > 1e-4 ? `${(dp * 1000).toFixed(1)} mm` : ''}${dq > 1e-3 ? ` ${(dq * 180 / Math.PI).toFixed(2)} deg` : ''}${ds > 1e-4 ? ` scale ${ds.toFixed(4)}` : ''} away from where it starts (a visible jump each cycle); make the motion periodic in duration, or bake with { loop: false }`);
      }
    }
    const events = (o.events || []).map((e) => {
      const time = e.time ?? e.t;
      if (typeof e.name !== 'string' || !/^[A-Za-z0-9_]+$/.test(e.name)) throw new Error(`THREEFOLD_SCHEMA_ERROR\nrig.bake('${name}'): event names are letters, digits and _, got ${JSON.stringify(e.name)}`);
      if (!(time >= 0 && time <= duration)) throw new Error(`THREEFOLD_SCHEMA_ERROR\nrig.bake('${name}'): event '${e.name}' at ${time} s is outside the clip (0..${duration} s)`);
      return { time, name: e.name };
    }).sort((a, b) => a.time - b.time);
    const clip = new THREE.AnimationClip(name, duration, tracks);
    clip.userData = { ...(clip.userData || {}), threefold: { loop, events, warnings, rig: opts.id || null } };
    clips.push(clip);
    root.animations = clips; // the Three.js convention: normalize() reads root.animations
    return clip;
  };

  return { root, joint, bake, joints, clips };
}