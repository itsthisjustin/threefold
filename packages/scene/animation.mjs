// Three.js animation clips -> sampled transform tracks.
//
// The clips are the ones Three.js plays: root.animations (what GLTFLoader
// fills, and the Three.js convention), or the source's `animations` export.
// Each clip is evaluated with Three.js's own AnimationMixer at a fixed rate,
// so interpolation (linear, discrete, cubic; quaternion slerp) means exactly
// what it means in Three.js. For every animated object we store its
// transform relative to its Defold parent game object (its motion group's
// parent), so static objects between them and animated parents are
// accounted for. Animated objects become independent game objects.
//
// Supported: position, quaternion (and rotation via the mixer), scale tracks
// on objects, and morphTargetInfluences tracks on meshes (sampled as weights).
// Other tracks (material properties, visibility) are reported and skipped.

import * as THREE from 'three';

export const SAMPLE_RATE = 30;
const r6 = (v) => Math.round(v * 1e6) / 1e6;
const TRANSFORM = new Set(['position', 'quaternion', 'scale', 'rotation']);

// Raw Three.js clips can carry the same markers as rig.bake. Work on a
// copy so validation never reorders or edits the author's source arrays.
function markers(clip, diag) {
  const input = clip.userData?.threefold?.events;
  if (input === undefined) return [];
  const report = message => diag?.('error', 'animation', clip.name, message);
  if (!Array.isArray(input)) { report('Expected an array of animation events'); return []; }
  const events = [];
  for (const [i, e] of input.entries()) {
    const time = e?.time ?? e?.t;
    if (!Number.isFinite(time) || time < 0 || r6(time) > r6(clip.duration) ||
        typeof e?.name !== 'string' || !e.name.trim()) {
      report(`Animation event ${i} needs a name and a finite time between 0 and ${clip.duration}`);
    } else events.push({time:r6(time), name:e.name});
  }
  return events.sort((a,b) => a.time-b.time);
}

/** Objects the clips move: Set<Object3D>; problems go to diag(level, code, where, message). */
export function animatedTargets(root, clips, diag) {
  const out = new Set(), names = new Set();
  for (const clip of clips) {
    if (names.has(clip.name)) diag('error', 'animation', clip.name, 'Duplicate animation clip name. Give each clip a unique name for playback and events.');
    names.add(clip.name);
    if (!Number.isFinite(clip.duration) || clip.duration < 0) {
      diag('error', 'animation', clip.name, 'Expected a finite, non-negative clip duration in seconds.');
      continue;
    }
    markers(clip, diag);
    for (const track of clip.tracks) {
      const p = THREE.PropertyBinding.parseTrackName(track.name);
      const node = THREE.PropertyBinding.findNode(root, p.nodeName);
      if (!node) { diag('warning', 'animation', clip.name, `track ${track.name}: no object named '${p.nodeName}'; skipped`); continue; }
      if (p.propertyName === 'morphTargetInfluences' && node.isMesh) continue;   // morphMeshes()
      if (!TRANSFORM.has(p.propertyName) || p.objectName) { diag('warning', 'animation', clip.name, `track ${track.name}: only position, quaternion, scale and morphTargetInfluences tracks are translated; skipped`); continue; }
      out.add(node);
    }
  }
  return out;
}

/** Meshes whose morph target weights the clips animate. */
export function morphMeshes(root, clips) {
  const out = new Set();
  for (const clip of clips) for (const track of clip.tracks) {
    const p = THREE.PropertyBinding.parseTrackName(track.name);
    const node = THREE.PropertyBinding.findNode(root, p.nodeName);
    if (node?.isMesh && p.propertyName === 'morphTargetInfluences') out.add(node);
  }
  return out;
}

/**
 * Sample every clip. objId: Map<Object3D, node id>; groupObj(nodeId): the
 * Object3D of the node's parent motion group (null at the top).
 * Returns [{ name, duration, rate, tracks: [{ node, samples: n, position, rotation, scale }] }].
 */
export function sampleClips(root, clips, targets, objId, groupObj, { rate = SAMPLE_RATE, morphs = new Set() } = {}) {
  if (!clips.length) return [];
  const rest = new Map([...targets].map((o) => [o, { p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() }]));
  const restWeights = new Map([...morphs].map((o) => [o, [...(o.morphTargetInfluences || [])]]));
  const out = [];
  const m = new THREE.Matrix4(), pw = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  for (const clip of clips) {
    if (!Number.isFinite(clip.duration) || clip.duration < 0) continue;
    const duration = r6(clip.duration), events = markers(clip);
    if (!clip.tracks.length || (!targets.size && !morphs.size)) {
      // Markers can drive gameplay even in a scene with no moving meshes.
      if (events.length) out.push({ name: clip.name, duration, rate, tracks: [], morph_tracks: [], events });
      continue;
    }
    const mixer = new THREE.AnimationMixer(root);
    const action = mixer.clipAction(clip);
    action.play();
    // The runtime interpolates at time * rate. Fit whole intervals into
    // the clip so completion and a final marker always see the last pose.
    const n = Math.max(2, Math.ceil(duration * rate - 1e-9) + 1);
    const sampleRate = duration > 0 ? (n - 1) / duration : rate;
    const moved = [...targets].filter((o) => clip.tracks.some((t) => THREE.PropertyBinding.findNode(root, THREE.PropertyBinding.parseTrackName(t.name).nodeName) === o));
    const tracks = moved.map((o) => ({ node: objId.get(o), samples: n, position: [], rotation: [], scale: [] }));
    const weighted = [...morphs].filter((o) => clip.tracks.some((t) => {
      const p = THREE.PropertyBinding.parseTrackName(t.name);
      return p.propertyName === 'morphTargetInfluences' && THREE.PropertyBinding.findNode(root, p.nodeName) === o;
    }));
    const wtracks = weighted.map((o) => ({ node: objId.get(o), samples: n, morph: [], targets: o.morphTargetInfluences.length }));
    for (let i = 0; i < n; i++) {
      // Preserve loop tangents between samples. At the endpoint clamp the
      // action so a discrete final key is visible without wrapping to zero.
      if (i === n - 1) {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      mixer.setTime(clip.duration * (i / (n - 1)));
      root.updateMatrixWorld(true);
      moved.forEach((o, k) => {
        const parent = groupObj(objId.get(o));
        m.copy(o.matrixWorld);
        if (parent) m.premultiply(pw.copy(parent.matrixWorld).invert());
        m.decompose(p, q, s);
        tracks[k].position.push(...p.toArray().map(r6));
        tracks[k].rotation.push(...q.toArray().map(r6));
        tracks[k].scale.push(...s.toArray().map(r6));
      });
      weighted.forEach((o, k) => wtracks[k].morph.push(...o.morphTargetInfluences.map(r6)));
    }
    action.stop();
    mixer.uncacheRoot(root);
    for (const [o, r] of rest) { o.position.copy(r.p); o.quaternion.copy(r.q); o.scale.copy(r.s); }
    for (const [o, w] of restWeights) w.forEach((v, i) => { o.morphTargetInfluences[i] = v; });
    root.updateMatrixWorld(true);
    out.push({ name: clip.name, duration, rate: sampleRate, tracks: tracks.filter((t) => t.node), morph_tracks: wtracks.filter((t) => t.node), events });
  }
  return out;
}
