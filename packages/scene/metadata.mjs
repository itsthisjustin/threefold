// Schema for userData.threefold: the semantic metadata authors attach to
// Three.js objects. This table is the single source of truth: validation,
// `threefold schema metadata --json` and the docs read it.
//
// Field spec: { type, desc, values?, fields?, items?, required? }
// type: "string" | "number" | "boolean" | "vec3" | "enum" | "object" | "array" | "any"

const vec3 = (desc) => ({ type: 'vec3', desc });

export const SHAPE = {
  type: 'object',
  desc: 'A collision shape in the owning object\'s local space (meters).',
  fields: {
    type: { type: 'enum', values: ['box', 'sphere', 'capsule'], required: true, desc: 'Shape kind.' },
    size: vec3('box: full extents [x, y, z].'),
    radius: { type: 'number', desc: 'sphere/capsule radius.' },
    height: { type: 'number', desc: 'capsule: total height along local Y.' },
    position: vec3('Centre offset. Default [0,0,0].'),
    rotation: vec3('Euler rotation in degrees (Y, X, Z order like the rest of ThreeFold). Default none.'),
  },
};

export const METADATA = {
  id: { type: 'string', desc: 'Stable identifier: letters, digits, _ and -. Required on anything with behaviour (interaction, collectible, container, independent motion, lights the game switches).' },
  zone: { type: 'string', desc: 'Spatial zone this object and its descendants belong to (room, floor, street section). Used for batching, culling, lighting and acoustics. Inherited.' },
  instances: { type: 'enum', values: ['auto', 'expanded', 'dynamic', 'pool'], desc: 'InstancedMesh only. auto selects shared Models when compatible, expanded bakes copies. dynamic supports indexed edits and pool starts hidden for acquire/release. Both require a shared Model and explicit id.' },
  autoInstance: { type: 'boolean', desc: 'Inherited by ordinary meshes. True considers even small repeated sets for shared Models, false keeps merged batches. By default only large, complete static batches qualify.' },
  spawnable: { type: 'object', desc: 'Also compile this rigid object as a Defold factory. The authored object stays in the scene.', fields: {
    capacity: { type: 'number', required: true, desc: 'Maximum live runtime copies, excluding the original. A positive integer.' },
  } },
  motion: { type: 'enum', values: ['static', 'independent'], desc: 'independent: keeps its own transform in Defold (doors, drawers, collectibles, machine parts). static (default): may be merged into batches. interaction, collectible, container and inspectable imply independent.' },
  persistent: { type: 'boolean', desc: 'The runtime saves and restores this object\'s state (open/closed, collected, contents).' },
  collision: {
    type: 'object',
    desc: 'Simplified collision. Never derived from the visual mesh unless asked.',
    fields: {
      type: { type: 'enum', values: ['box', 'sphere', 'capsule', 'compound', 'bounds'], required: true, desc: 'One shape, several (compound + shapes), or bounds: an axis-aligned box fitted to this object\'s geometry.' },
      shapes: { type: 'array', items: SHAPE, desc: 'compound: the shapes.' },
      size: vec3('box size.'), radius: { type: 'number', desc: 'sphere/capsule radius.' }, height: { type: 'number', desc: 'capsule height.' },
      position: vec3('Single shape centre.'), rotation: vec3('Single shape rotation, degrees.'),
      padding: { type: 'number', desc: 'bounds: grow (or shrink, negative) the fitted box, meters.' },
      group: { type: 'string', desc: 'Collision group. Default "world".' },
      mask: { type: 'array', items: { type: 'string' }, desc: 'Groups it collides with. Default ["player", "world"].' },
      trigger: { type: 'boolean', desc: 'Trigger volume: reports overlaps, does not block.' },
    },
  },
  interaction: {
    type: 'object',
    desc: 'Makes the object a raycast interaction target with a built-in behaviour.',
    fields: {
      type: { type: 'enum', values: ['slider', 'hinge', 'switch', 'inspect', 'button'], required: true, desc: 'slider: moves along axis; hinge: rotates about axis through pivot; switch: toggles a light group or power circuit; inspect: shows a description; button: sends an event only.' },
      axis: vec3('slider: direction of travel (local). hinge: rotation axis (local).'),
      distance: { type: 'number', desc: 'slider: travel in meters.' },
      angle: { type: 'number', desc: 'hinge: opening angle in degrees.' },
      pivot: vec3('hinge: point the axis passes through (local). Default origin.'),
      duration: { type: 'number', desc: 'Seconds to open or close. Default 0.3.' },
      prompt: { type: 'string', desc: 'Text the game can show ("Open drawer").' },
      target: { type: 'object', desc: 'Raycast target shape (SHAPE). Default: bounds of the object.' },
      controls: { type: 'string', desc: 'switch: id of the light group or circuit it toggles.' },
      initial: { type: 'enum', values: ['closed', 'open', 'on', 'off'], desc: 'Initial state.' },
      latch: { type: 'boolean', desc: 'hinge: emit "latched" when it reaches the closed position. Default true.' },
      latch_sound: { type: 'string', desc: 'hinge: sound cue carried by the latched event.' },
    },
  },
  contract: { type: 'object', desc: 'Set by threefold/authoring functional.* constructors: the functional contract (type, dimensions, pivot, anchors) that owns collision, interaction and events. The visual under it is substitutable.' },
  visual: { type: 'string', desc: 'Set by functional.* constructors on the visual container: which representation it is (graybox, final, ...).' },
  container: { type: 'object', desc: 'Holds items.', fields: { capacity: { type: 'number', desc: 'Slots.' }, anchor: { type: 'string', desc: 'Anchor where contents sit.' } } },
  collectible: { type: 'object', desc: 'Can be picked up.', fields: { item: { type: 'string', required: true, desc: 'Item type id the game understands.' }, count: { type: 'number', desc: 'Default 1.' }, prompt: { type: 'string', desc: 'Text for the game.' } } },
  inspectable: { type: 'object', desc: 'Can be examined.', fields: { title: { type: 'string', desc: '' }, text: { type: 'string', desc: '' } } },
  lock: { type: 'object', desc: 'Blocks its interaction until unlocked.', fields: { key: { type: 'string', desc: 'Item id that unlocks it.' }, locked: { type: 'boolean', desc: 'Default true.' } } },
  power: { type: 'object', desc: 'Belongs to an electrical circuit.', fields: { circuit: { type: 'string', required: true, desc: 'Circuit id.' } } },
  light: { type: 'object', desc: 'Extra light data on a Three.js light.', fields: { group: { type: 'string', desc: 'Light group a switch can toggle.' }, dynamic: { type: 'boolean', desc: 'Never baked; the runtime moves or switches it.' }, flashlight: { type: 'boolean', desc: 'Attached to the player camera.' } } },
  audio: { type: 'object', desc: 'A sound emitter: what sound() from threefold/authoring makes (the counterpart of THREE.PositionalAudio / THREE.Audio, which need WebAudio and cannot exist in Node).', fields: {
    sound: { type: 'string', required: true, desc: 'Sound file (.wav 16-bit PCM or .ogg Vorbis), absolute or relative to the project.' },
    loop: { type: 'boolean', desc: 'Loop (default false).' },
    gain: { type: 'number', desc: 'Volume, 0..1 (THREE.Audio setVolume). Default 1.' },
    autoplay: { type: 'boolean', desc: 'Start at launch (default false).' },
    positional: { type: 'boolean', desc: 'Attenuated and panned from the listener (the camera), like PositionalAudio. Default true; false = THREE.Audio (plain stereo).' },
    ref_distance: { type: 'number', desc: 'PositionalAudio refDistance (default 1).' },
    rolloff: { type: 'number', desc: 'PositionalAudio rolloffFactor (default 1).' },
    max_distance: { type: 'number', desc: 'PositionalAudio maxDistance (default 10000; matters for linear).' },
    distance_model: { type: 'enum', values: ['inverse', 'linear', 'exponential'], desc: 'PositionalAudio distanceModel (default inverse).' },
    radius: { type: 'number', desc: 'Deprecated; use max_distance.' },
  } },
  acoustics: { type: 'object', desc: 'On a zone root: room acoustics.', fields: { preset: { type: 'string', desc: '' }, reverb: { type: 'number', desc: '0..1' }, absorption: { type: 'number', desc: '0..1' } } },
  anchors: { type: 'object', desc: 'Named attachment points: { name: { position, normal } } in local space.' },
  viewmodel: { type: 'object', desc: 'On a top-level group: a first-person viewmodel (what Three.js expresses as an object parented to the camera). Its local frame is camera space (-Z forward, +Y up, +X right): every frame it is placed at the camera, drawn after the world with the depth cleared (it never cuts into walls) and its own projection. Lights inside it (a flashlight beam) light the world from where they are. Its meshes cast no sun shadow.', fields: {
    fov: { type: 'number', desc: 'Vertical field of view for drawing it, degrees (default: the camera\'s).' },
    near: { type: 'number', desc: 'Near plane for drawing it, metres (default 0.01).' },
  } },
  shadow: { type: 'boolean', desc: 'On a mesh or group: false = does not cast sun shadows (glass, glow bulbs, decals). On the sun (first DirectionalLight): false = no shadow map. Default true for meshes and the sun, whatever Object3D.castShadow says (Three.js defaults it to false).' },
  uv: { type: 'enum', values: ['box', 'world', 'keep'], desc: 'On a material or mesh, for textures authored in meters: box re-projects UVs in meters with U along each piece\'s longest side, so grain follows boards; world projects from world coordinates with V up, so courses stay level across pieces; keep (default) uses the geometry\'s own UVs.' },
  autoplay: { type: 'any', desc: 'On the root: animation clips that start playing at launch, by name ("spin") or { clip, loop, speed }. Default loop: true.' },
  script: { type: 'string', desc: 'Gameplay script this object runs: a TypeScript file (path relative to the source module, e.g. "./scripts/lamp.ts") or a standard script "threefold:<name>" (stdlib/: hinge, slider, collectible, switch, button, inspectable). Compiled to Lua; the object becomes independent. See packages/scripts/types/runtime.d.ts.' },
  props: { type: 'any', desc: 'Properties passed to the script as self.props (plain values).' },
  custom: { type: 'any', desc: 'Anything game-specific. Passed through to the runtime untouched.' },
};

const ID_RE = /^[A-Za-z0-9_-]+$/;

function checkValue(spec, v, path, out) {
  if (v === undefined || v === null) return;
  switch (spec.type) {
    case 'any': return;
    case 'string': if (typeof v !== 'string') out.push(`${path}: expected a string`); return;
    case 'number': if (typeof v !== 'number' || !Number.isFinite(v)) out.push(`${path}: expected a number`); return;
    case 'boolean': if (typeof v !== 'boolean') out.push(`${path}: expected true or false`); return;
    case 'vec3':
      if (!Array.isArray(v) || v.length !== 3 || v.some((x) => typeof x !== 'number' || !Number.isFinite(x))) out.push(`${path}: expected [x, y, z]`);
      return;
    case 'enum': if (!spec.values.includes(v)) out.push(`${path}: '${v}' is not one of ${spec.values.join(', ')}`); return;
    case 'array':
      if (!Array.isArray(v)) { out.push(`${path}: expected an array`); return; }
      v.forEach((x, i) => checkValue(spec.items, x, `${path}[${i}]`, out));
      return;
    case 'object':
      if (typeof v !== 'object' || Array.isArray(v)) { out.push(`${path}: expected an object`); return; }
      if (spec.fields) {
        for (const k of Object.keys(v)) {
          if (!spec.fields[k]) out.push(`${path}.${k}: unknown field (known: ${Object.keys(spec.fields).join(', ')})`);
          else checkValue(spec.fields[k], v[k], `${path}.${k}`, out);
        }
        for (const [k, f] of Object.entries(spec.fields)) if (f.required && v[k] === undefined) out.push(`${path}.${k}: required`);
      }
      return;
  }
}

/** Validate one userData.threefold object. Returns a list of error strings. */
export function validateMetadata(meta, where) {
  const out = [];
  if (typeof meta !== 'object' || meta === null) return [`${where}: userData.threefold must be an object`];
  for (const k of Object.keys(meta)) {
    if (!METADATA[k]) out.push(`${where}.${k}: unknown metadata field (known: ${Object.keys(METADATA).join(', ')})`);
    else checkValue(METADATA[k], meta[k], `${where}.${k}`, out);
  }
  if (meta.id !== undefined && typeof meta.id === 'string' && !ID_RE.test(meta.id)) out.push(`${where}.id: '${meta.id}' may only contain letters, digits, _ and -`);
  if (meta.spawnable && (!Number.isSafeInteger(meta.spawnable.capacity) || meta.spawnable.capacity < 1))
    out.push(`${where}.spawnable.capacity: expected a positive integer`);
  const c = meta.collision;
  if (c && c.type === 'compound' && !Array.isArray(c.shapes)) out.push(`${where}.collision: compound needs shapes`);
  if (c && c.type === 'box' && !c.size) out.push(`${where}.collision: box needs size`);
  if (c && (c.type === 'sphere' || c.type === 'capsule') && !c.radius) out.push(`${where}.collision: ${c.type} needs radius`);
  for (const s of (c && c.shapes) || []) {
    if (s.type === 'box' && !s.size) out.push(`${where}.collision.shapes: box needs size`);
    if ((s.type === 'sphere' || s.type === 'capsule') && !s.radius) out.push(`${where}.collision.shapes: ${s.type} needs radius`);
  }
  const it = meta.interaction;
  if (it && it.type === 'slider' && (!it.axis || !it.distance)) out.push(`${where}.interaction: slider needs axis and distance`);
  if (it && it.type === 'hinge' && (!it.axis || !it.angle)) out.push(`${where}.interaction: hinge needs axis and angle`);
  return out;
}
