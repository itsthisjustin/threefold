// An aluminium flashlight: the first-person flashlight reference asset.
// Anodised body with knurled grip rings, a flared head with a reflector, LED
// and lens, a rubber tail switch and a pocket clip.
//
// A rig: the `grip` joint carries everything (so the beam moves with it), the
// `switch` joint the button. Clips, authored for holding it in first person:
//
//   raise   (0.45 s, once)  from below the view into the hand; event `ready`
//   lower   (0.40 s, once)  back down; event `lowered`
//   inspect (2.4 s, once)   turned to show the switch side and the tail, and back
//   click   (0.18 s, once)  the switch pressed and released; event `click`
//
// The beam is a SpotLight inside the grip joint at the emitter anchor (its id
// is `<id>_beam`); a scene that holds the flashlight as a viewmodel switches
// it with `player: { flashlight: { light: '<id>_beam' } }`.
//
//   threefold render equipment.flashlight --views all
//
// Origin: on the floor under the middle of the body, lying along Z with the
// lens towards +Z (front +Z).

import * as THREE from 'three';
import { builder, meta, rig } from 'threefold/authoring';

// Materials: plain Three.js, one instance each so meshes that share one batch together.
const MAT = {
  metalBrushedSteel: new THREE.MeshStandardMaterial({ color: 0x94969c, roughness: 0.5, metalness: 0.85 }),
  metalSilver: new THREE.MeshStandardMaterial({ color: 0xbfc2c7, roughness: 0.2, metalness: 0.95 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x1f1f1f, roughness: 0.9, metalness: 0 }),
};

export const id = 'equipment.flashlight';
export const description = 'Aluminium flashlight rig: body, knurled grip, head with reflector, LED and lens, tail switch, clip; raise, lower, inspect and click clips; a SpotLight beam at the emitter.';
export const params = {
  light: { type: 'number', default: 30, min: 0, max: 400, description: 'Beam intensity (candela); 0 = no beam.' },
  angle: { type: 'number', default: 20, min: 4, max: 60, description: 'Beam half-angle (degrees).' },
  color: { type: 'color', default: '#2b3138', description: 'Anodising colour.' },
  id: { type: 'string', default: 'flashlight', description: 'Rig id: joint ids are <id>_<joint>, the beam <id>_beam.' },
};
export const views = {
  detail: { eye: [0.16, 0.12, 0.2], target: [0, 0.022, 0.01], fov: 35 },
  head: { eye: [0.05, 0.05, 0.22], target: [0, 0.022, 0.07], fov: 30 },
};

const R = 0.016;               // body radius
const AXIS = 0.023;            // height of the axis when lying on the floor (the head's radius)
const LENS_Z = 0.0872;         // the emitter: the lens's face

export default function flashlight({ light = 30, angle = 20, color = '#2b3138', id = 'flashlight' } = {}) {
  const r = rig({ id });
  const anodised = new THREE.MeshStandardMaterial({ name: 'flashlight_anodised', color, roughness: 0.38, metalness: 0.65 });
  const alu = MAT.metalBrushedSteel;
  const chrome = MAT.metalSilver;
  const rubber = MAT.rubber;
  // the lens is drawn opaque (a viewmodel's own pass is opaque): a faint blue-white sheen over the reflector
  const lens = new THREE.MeshStandardMaterial({ name: 'flashlight_lens', color: 0xb8c4cc, roughness: 0.04, metalness: 0.6 });
  const led = new THREE.MeshStandardMaterial({ name: 'flashlight_led', color: 0xfff6e0, emissive: 0xfff2d8, emissiveIntensity: 3, roughness: 0.4 });

  const grip = r.joint('grip', { position: [0, AXIS, 0] });
  meta(grip, { anchors: {
    grip: { position: [0, 0, -0.02], normal: [0, 1, 0] },
    emitter: { position: [0, 0, LENS_Z], normal: [0, 0, 1] },
  } });
  const b = builder();
  grip.add(b.root);
  const along = (z0, z1, rad, mat, o = {}) => b.rod(mat, [0, 0, z0], [0, 0, z1], rad, { segments: 32, ...o });
  // body: tail cap, tube, flare, head, bezel
  along(-0.09, -0.074, R + 0.0012, anodised, { name: 'tail_cap' });
  along(-0.074, 0.038, R, anodised, { name: 'body' });
  along(0.038, 0.072, R, anodised, { r2: 0.0215, name: 'flare' });
  along(0.072, 0.085, 0.0215, anodised, { name: 'head' });
  b.loop(alu, [0, 0, 0.0868], 0.0205, 0.0026, { sides: 12, segments: 48, name: 'bezel' });
  // knurled grip: raised rings
  for (let i = 0; i < 6; i++) b.loop(alu, [0, 0, -0.05 + i * 0.012], R - 0.0002, 0.0009, { sides: 6, segments: 40, name: 'grip_ring' });
  // head face: a chrome reflector ring, the LED in its middle, the lens in front (inside the bezel)
  along(0.085, 0.0858, 0.0195, chrome, { name: 'reflector' });
  along(0.0858, 0.0866, 0.0048, led, { name: 'led', shadow: false });
  b.loop(chrome, [0, 0, 0.0859], 0.011, 0.0012, { sides: 6, segments: 32, name: 'reflector_step' });
  along(0.0866, LENS_Z, 0.0185, lens, { name: 'lens', shadow: false });
  // pocket clip along the body
  b.box(chrome, [0, R + 0.0022, -0.055], 0.006, 0.0014, 0.05, { bevel: 0.0005, name: 'clip' });
  b.box(chrome, [0, R + 0.0012, -0.079], 0.0075, 0.003, 0.008, { bevel: 0.0008, name: 'clip_base' });

  // tail switch: a rubber button on its own joint (it moves in `click`)
  const sw = r.joint('switch', { parent: grip, position: [0, 0, -0.09] });
  const bs = builder();
  sw.add(bs.root);
  bs.rod(rubber, [0, 0, 0.001], [0, 0, -0.0045], 0.0085, { segments: 24, name: 'switch' });

  if (light > 0) {
    const beam = new THREE.SpotLight(0xfff4e2, light, 14, THREE.MathUtils.degToRad(angle), 0.45);
    beam.name = `${id}_beam`;
    meta(beam, { id: `${id}_beam` });
    beam.position.set(0, 0, LENS_Z + 0.002);
    beam.target.position.set(0, 0, LENS_Z + 1);
    grip.add(beam, beam.target);
  }

  // --- clips (the authored pose is the rest pose: held, pointing ahead) ---
  const deg = THREE.MathUtils.degToRad;
  const ease = (u) => u * u * (3 - 2 * u);
  const lowered = (k) => {                 // k = 0 held .. 1 lowered out of view
    grip.position.set(0, AXIS - 0.16 * k, -0.05 * k);
    grip.rotation.set(deg(38) * k, 0, deg(-12) * k);
  };
  r.bake('raise', 0.45, (t) => lowered(1 - ease(t / 0.45)), { loop: false, events: [{ time: 0.45, name: 'ready' }] });
  r.bake('lower', 0.4, (t) => lowered(ease(t / 0.4)), { loop: false, events: [{ time: 0.4, name: 'lowered' }] });
  r.bake('inspect', 2.4, (t) => {
    // turn towards the viewer and roll to show the switch side, hold, return
    const u = t / 2.4;
    const k = u < 0.3 ? ease(u / 0.3) : u < 0.7 ? 1 : 1 - ease((u - 0.7) / 0.3);
    grip.position.set(-0.03 * k, AXIS + 0.025 * k, 0.02 * k);
    grip.rotation.set(deg(-15) * k, deg(-70) * k, deg(150) * k);
  }, { loop: false });
  r.bake('click', 0.18, (t) => {
    const u = t / 0.18;
    sw.position.z = -0.09 + 0.0025 * (u < 0.33 ? ease(u / 0.33) : 1 - ease((u - 0.33) / 0.67));
  }, { loop: false, events: [{ time: 0.06, name: 'click' }] });

  return r.root;
}
