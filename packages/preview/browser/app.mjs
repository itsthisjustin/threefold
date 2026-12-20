// ThreeFold browser preview: renders the authored Three.js scene directly
// from source, with the same meter UVs (box/world projection, on request) and
// the same camera views as the Defold build, so the two can be
// compared. It is an authoring tool: the Defold render is the reference.
//
// Keys: 1-9 views · O orbit camera · W wireframe · B bounds · C collision overlay
//       Z zone colors · H HUD · F flashlight
// Automation: window.threefold.run({ cmd, ... }) and window.threefold_ready,
// the same interface the Defold runtime exposes (see packages/preview/automation).

import * as THREE from 'three';
import { previewClips } from './clips.mjs';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { applyBoxUVs, applyWorldUVs, uvModeFor } from '/packages/scene/uv.mjs';
import { autoViews, sunFrame } from '/packages/compiler/lighting.mjs';
import { stage, needsStage } from '/packages/authoring/stage.mjs';

const hud = document.getElementById('hud');
const q = new URLSearchParams(location.search);

const studio = q.has('item');
const cfg = studio ? await studioConfig(q) : await (await fetch('/api/config')).json();

async function studioConfig(query) {
  const { parseParameters } = await import('../../authoring/params.mjs');
  const { entries } = await (await fetch('/api/studio.json')).json();
  const entry = entries.find(e => e.id === query.get('item'));
  if (!entry) throw new Error('Unknown Studio item');
  const params = parseParameters(entry.schema, JSON.parse(query.get('params') || '{}'));
  return { source: entry.source, params, bundled: entry.id !== 'project' };
}
// the visual representation of functional objects (graybox | final), as the CLI's --visual
{ const { setVisualMode } = await import('/packages/authoring/functional.mjs'); setVisualMode(cfg.visual || 'final'); }
// A texture() starts its file request synchronously but may finish after the
// first frames. Captures and GLB exports must wait for the actual pixels.
let images, loaded;
const failed = [];
THREE.DefaultLoadingManager.onStart = () => { images = new Promise(resolve => { loaded = resolve; }); };
THREE.DefaultLoadingManager.onLoad = () => loaded?.();
THREE.DefaultLoadingManager.onError = url => failed.push(url);
let mod;
try {
  mod = await import(cfg.source + `?v=${Date.now()}`);
} catch (e) {
  window.threefold_error = `import ${cfg.source}: ${e.message}`;
  throw e;
}
const params = { ...Object.fromEntries(Object.entries(mod.params || {}).map(([k, s]) => [k, s.default])), ...cfg.params };
let result = typeof mod.default === 'function' ? await mod.default(params) : mod.default;
await images;
if (failed.length) throw new Error('Could not load ' + failed.join(', '));
const root = result.isObject3D ? result : (result.root || result.scene);
const extra = result.isObject3D ? {} : result;
// assets without lights get the same ground and sky as in the compiler
const stageOpt = extra.stage ?? mod.stage;
const stageFrame = stageOpt !== false && needsStage(root) ? stage(root, typeof stageOpt === 'object' ? stageOpt : {}) : null;
const views0 = extra.views || mod.views || {};
const lightingOpt = extra.lighting || mod.lighting || {};
const playerOpt = extra.player || mod.player || null;
const declaredPasses = extra.passes || mod.passes || [];

// --- renderer ----------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);

const scene = root.isScene ? root : new THREE.Scene();
if (!root.isScene) scene.add(root);
// Scripts pick the active HUD and effects when the game starts. Preview
// the same initial frame in Three.js, where gameplay scripts do not run.
root.traverse(o => {
  if (o.userData.previewHidden) o.visible = false;
  if (o.isInstancedMesh && o.userData.threefold?.instances === 'pool') {
    // The browser renders the initial empty pool. Keep the authored bounds
    // for the default cameras and let ordinary children remain visible.
    o.computeBoundingBox();
    o.count = 0;
  }
});
const bg = lightingOpt.background || [0.16, 0.17, 0.19];
scene.background = new THREE.Color().setRGB(bg[0], bg[1], bg[2], THREE.SRGBColorSpace);
scene.updateMatrixWorld(true);

// --- meter UVs, on request (userData.threefold.uv) ------------------------------
// same rule as the compiler (packages/scene/normalize.mjs)
scene.traverse((o) => {
  if (!o.isMesh) return;
  const mats = [].concat(o.material);
  const modes = mats.map((m) => uvModeFor(m.userData?.threefold?.uv));
  const mode = o.userData?.threefold?.uv || (modes.includes('world') ? 'world' : modes.includes('box') ? 'box' : 'keep');
  if (mode === 'box') {
    const s = new THREE.Vector3(); o.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), s);
    o.geometry = applyBoxUVs(o.geometry, s);
  }
  if (mode === 'world') o.geometry = applyWorldUVs(o.geometry, o.matrixWorld);
  if (o.geometry.attributes.uv && !o.geometry.attributes.uv1) o.geometry.setAttribute('uv1', o.geometry.attributes.uv);
  let sh; for (let p = o; p && sh === undefined; p = p.parent) sh = p.userData?.threefold?.shadow;
  o.castShadow = sh !== false; o.receiveShadow = true;
});

// --- lights: as authored; shadows only from the sun (like the Defold renderer)
const bounds = stageFrame ? stageFrame.clone() : new THREE.Box3().setFromObject(scene);
const shadowFrame = sunFrame(bounds, lightingOpt.shadows, (_, code, where, why) => {
  throw new Error(where + ' ' + why);
});
scene.traverse((o) => {
  if (o.isDirectionalLight) {
    o.castShadow = !!shadowFrame && (extra.shadows ?? mod.shadows) !== false && o.userData?.threefold?.shadow !== false;
    if (!o.castShadow) return;
    const r = shadowFrame.radius;
    const focus = new THREE.Vector3(...shadowFrame.center);
    Object.assign(o.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: r * .5, far: r * 5.5 });
    // direction towards the light, as authored (position relative to its target)
    const dir = o.position.clone().sub(o.target.position).normalize();
    o.position.copy(focus).addScaledVector(dir, r * 3);
    o.target.position.copy(focus); scene.add(o.target);
    o.shadow.mapSize.set(2048, 2048); o.shadow.bias = -0.0004; o.shadow.normalBias = 0.02;
    o.shadow.camera.updateProjectionMatrix();
  } else if (o.isLight) o.castShadow = false;
});

// Ambient and hemisphere lights become an environment, the same sky/ground
// hemisphere the Defold renderer uses for diffuse fill and reflections
// (main/shaders/threefold.fp): without one, metals render black in Three.js.
// A scene with its own environment keeps it (and its ambient lights).
if (!scene.environment) {
  const amb = [];
  scene.traverse((o) => { if (o.isAmbientLight || o.isHemisphereLight) amb.push(o); });
  let k = 0; const sky = new THREE.Color(0, 0, 0);
  for (const a of amb) { sky.add(a.color.clone().multiplyScalar(a.intensity / Math.PI)); k += a.intensity / Math.PI; a.visible = false; }
  if (k > 0) {
    sky.multiplyScalar(1 / k);
    const ground = sky.clone().multiply(new THREE.Color(0.32, 0.30, 0.28));
    const W = 64, H = 32, data = new Float32Array(W * H * 4);
    for (let j = 0; j < H; j++) {
      // DataTexture row 0 is the bottom of the equirectangular map (v = 0: straight down)
      const y = Math.sin(((j + 0.5) / H - 0.5) * Math.PI);
      const t = THREE.MathUtils.smoothstep(y, -0.3, 0.5);
      const c = ground.clone().lerp(sky, t).multiplyScalar(k);
      for (let i = 0; i < W; i++) data.set([c.r, c.g, c.b, 1], (j * W + i) * 4);
    }
    const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
    tex.mapping = THREE.EquirectangularReflectionMapping; tex.needsUpdate = true;
    scene.environment = new THREE.PMREMGenerator(renderer).fromEquirectangular(tex).texture;
  }
}

// --- local AO (export const ao): the same bake as the compiler
// (packages/scene/ao.mjs), per motion root, applied to Three.js's ambient
// occlusion term (indirect diffuse and specular only, like the Defold shader)
if (mod.ao || extra.ao) {
  const { AO_DEFAULTS, buildBVH, bakeAO } = await import('/packages/scene/ao.mjs');
  const opts = { ...AO_DEFAULTS, ...((extra.ao ?? mod.ao) === true ? {} : (extra.ao ?? mod.ao)) };
  scene.updateMatrixWorld(true);
  const isRoot = (o) => { const t = o.userData?.threefold; return !!t && (t.motion === 'independent' || t.script || t.interaction || t.collectible || t.container || t.inspectable); };
  const rootOf = (o) => { for (let p = o; p; p = p.parent) if (isRoot(p)) return p; return scene; };
  const groups = new Map();
  scene.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || !o.visible || !o.geometry?.attributes?.position) return;
    const r = rootOf(o);
    if (opts.volumes && (r !== scene || o.isSkinnedMesh || o.morphTargetInfluences ||
        [].concat(o.material).every(m => m.transparent))) return;
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(o);
  });
  const world = (m) => {
    // per triangle corner, like the compiler's batches (same large-triangle rule)
    if (m.geometry.index) m.geometry = m.geometry.toNonIndexed(); else m.geometry = m.geometry.clone();
    if (!m.geometry.attributes.normal) m.geometry.computeVertexNormals();
    const P = m.geometry.attributes.position, N = m.geometry.attributes.normal;
    const nm = new THREE.Matrix3().getNormalMatrix(m.matrixWorld), v = new THREE.Vector3();
    const pts = new Float32Array(P.count * 3), nor = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld); pts.set([v.x, v.y, v.z], i * 3);
      v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.set([v.x, v.y, v.z], i * 3);
    }
    const idx = m.geometry.index;
    const tri = idx ? Array.from(idx.array) : Array.from({ length: P.count }, (_, i) => i);
    const tris = new Float32Array(tri.length * 3);
    tri.forEach((k, j) => tris.set(pts.subarray(k * 3, k * 3 + 3), j * 3));
    return { pts, nor, tris };
  };
  const t0 = performance.now();
  for (const meshes of groups.values()) {
    const w = meshes.map(world);
    if (opts.volumes) {
      const { bakeStaticAO } = await import('/packages/compiler/ao.mjs');
      const batches = w.map(m => ({ positions: m.pts, normals: m.nor }));
      bakeStaticAO(batches, opts.volumes, opts);
      meshes.forEach((m,i) => m.geometry.setAttribute('ao', new THREE.BufferAttribute(
        batches[i].ao ?? new Float32Array(w[i].pts.length/3).fill(1), 1)));
      continue;
    }
    const transparent = (m) => [].concat(m.material).every((x) => x.transparent && x.opacity < 1);
    const occ = w.filter((_, i) => !transparent(meshes[i]));
    const all = new Float32Array(occ.reduce((s, x) => s + x.tris.length, 0));
    let at = 0; for (const x of occ) { all.set(x.tris, at); at += x.tris.length; }
    const bvh = buildBVH(all);
    meshes.forEach((m, i) => {
      m.geometry.setAttribute('ao', new THREE.BufferAttribute(bakeAO(w[i].pts, w[i].nor, bvh, opts), 1));
    });
  }
  const patched = new Set();
  scene.traverse((o) => {
    if (!o.isMesh) return;
    if (!o.geometry.attributes.ao) o.geometry.setAttribute('ao', new THREE.BufferAttribute(new Float32Array(o.geometry.attributes.position.count).fill(1), 1));
    for (const mat of [].concat(o.material)) {
      if (patched.has(mat)) continue;
      // a ShaderMaterial is the author's own GLSL, translated as written for Defold: leave it as it is
      if (mat.isShaderMaterial) continue;
      patched.add(mat);
      mat.onBeforeCompile = (sh) => {
        sh.vertexShader = 'attribute float ao;\nvarying float vBakedAo;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvBakedAo = ao;');
        sh.fragmentShader = 'varying float vBakedAo;\n' + sh.fragmentShader.replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= vBakedAo;\n\treflectedLight.indirectSpecular *= vBakedAo;\n\t#include <aomap_fragment>');
      };
      mat.customProgramCacheKey = () => 'threefold-baked-ao';
      mat.needsUpdate = true;
    }
  });
  console.log(`THREEFOLD_AO ${groups.size} groups in ${Math.round(performance.now() - t0)} ms`);
}

// --- camera + views ------------------------------------------------------------
const views = { ...autoViews(bounds), ...views0 };
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.03, 300);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enabled = false;
let viewmodelShown = false;
let redraw = true;
function setView(v) {
  redraw = true;
  viewmodelShown = !!v.viewmodel;
  camera.position.set(...(v.eye || v.position));
  camera.fov = v.fov || 50; camera.near = v.near ?? 0.03; camera.far = v.far ?? 300; camera.updateProjectionMatrix();   // as the Defold side (preview.script)
  const t = new THREE.Vector3(...(v.target || v.lookAt));
  camera.lookAt(t); controls.target.copy(t);
}
// A generated room can disappear when the layout or active floor changes.
const requestedView = q.get('view');
const viewName = (studio && !Object.hasOwn(views, requestedView) ? null : requestedView) || Object.keys(views0)[0] || 'three_quarter';
if (!views[viewName]) { window.threefold_error = `unknown view '${viewName}'. Available: ${Object.keys(views).sort().join(', ')}`; throw new Error(window.threefold_error); }
setView(views[viewName]);

// flashlight (follows the camera)
const fl = playerOpt?.flashlight;
const flashlight = new THREE.SpotLight(new THREE.Color().setRGB(...(fl?.color || [1, 0.95, 0.85]), THREE.SRGBColorSpace), fl?.intensity ?? 25, fl?.range ?? 10, THREE.MathUtils.degToRad(fl?.angle ?? 24), fl?.penumbra ?? 0.35, 2);
flashlight.visible = false;
scene.add(flashlight, flashlight.target);

// first-person viewmodels (userData.threefold.viewmodel): as the Defold runtime
// does, placed at the camera every frame and drawn in a second pass with the
// depth cleared and their own field of view and near plane; shown with a view
// or camera that asks for it (viewmodel: true). Lights inside them light the
// world wherever they are: lights are on every layer, the viewmodel's meshes
// only on layer 1, so the world pass doesn't draw them and the viewmodel pass
// draws nothing else.
const viewmodels = [];
scene.traverse((o) => { if (o.userData?.threefold?.viewmodel) viewmodels.push(o); });
const vmCamera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.01, 10);
vmCamera.layers.set(1);
for (const vm of viewmodels) vm.traverse((o) => { if (o.isMesh || o.isPoints || o.isLine || o.isSprite) { o.layers.set(1); o.castShadow = false; } });
scene.traverse((o) => { if (o.isLight) o.layers.enableAll(); });
// a flashlight that is a light of the scene (player.flashlight.light: a beam in a viewmodel) is switched, not added
const beam = fl?.light ? (() => { let b = null; scene.traverse((o) => { if (o.isLight && (o.userData?.threefold?.id === fl.light || o.name === fl.light)) b = o; }); return b; })() : null;
const beamFull = beam?.intensity ?? 0;
if (beam) beam.intensity = fl.on ? beamFull : 0;
// held by the player: at the player's eye (the spawn pose here: the browser
// has no player physics) unless the view asks to show it at its own camera
const holder = new THREE.Object3D();
if (playerOpt?.spawn) {
  const sp = playerOpt.spawn, eye = playerOpt.props?.eye_height ?? 1.62;
  holder.position.set(sp.position[0], sp.position[1] + eye, sp.position[2]);
  holder.rotation.set(THREE.MathUtils.degToRad(sp.pitch || 0), THREE.MathUtils.degToRad(sp.yaw || 0), 0, 'YXZ');
  holder.updateMatrixWorld(true);
}
function placeViewmodels() {
  camera.updateMatrixWorld();
  const at = viewmodelShown || !playerOpt?.spawn ? camera.matrixWorld : holder.matrixWorld;
  for (const vm of viewmodels) {
    const parentInv = vm.parent ? new THREE.Matrix4().copy(vm.parent.matrixWorld).invert() : new THREE.Matrix4();
    new THREE.Matrix4().multiplyMatrices(parentInv, at).decompose(vm.position, vm.quaternion, vm.scale);
  }
}

// --- interaction (inspection only: no player physics in the browser) ------------
const objects = {};
scene.traverse((o) => {
  const m = o.userData?.threefold;
  if (m?.id && (m.interaction || m.collectible || m.inspectable)) objects[m.id] = { obj: o, meta: m, base: o.position.clone(), baseQ: o.quaternion.clone(), open: false, t: 0, collected: false };
});
const inventory = {};
function activate(id) {
  redraw = true;
  const r = objects[id];
  if (!r) return { ok: false, error: `no interactive object '${id}'` };
  if (r.collected) return { ok: false, error: `${id} was already collected` };
  if (r.meta.collectible) { r.collected = true; r.obj.visible = false; const it = r.meta.collectible.item; inventory[it] = (inventory[it] || 0) + (r.meta.collectible.count || 1); return { ok: true, object: id, result: 'collected', item: it }; }
  const it = r.meta.interaction;
  if (it?.type === 'slider' || it?.type === 'hinge') { r.open = !r.open; return { ok: true, object: id, result: r.open ? 'opening' : 'closing' }; }
  return { ok: true, object: id, result: it?.type || 'inspect' };
}
function animate(dt) {
  let moving = false;
  for (const r of Object.values(objects)) {
    const it = r.meta.interaction; if (!it || r.collected) continue;
    const target = r.open ? 1 : 0;
    if (r.t === target) continue;
    moving = true;
    const step = dt / (it.duration || 0.3);
    r.t = r.t < target ? Math.min(target, r.t + step) : Math.max(target, r.t - step);
    if (it.type === 'slider') r.obj.position.copy(r.base).add(new THREE.Vector3(...it.axis).normalize().applyQuaternion(r.baseQ).multiplyScalar(it.distance * r.t));
    if (it.type === 'hinge') {
      const qh = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...it.axis).normalize(), THREE.MathUtils.degToRad(it.angle) * r.t);
      const pivot = new THREE.Vector3(...(it.pivot || [0, 0, 0]));
      r.obj.quaternion.copy(r.baseQ).multiply(qh);
      r.obj.position.copy(r.base).add(pivot.clone().sub(pivot.clone().applyQuaternion(qh)).applyQuaternion(r.baseQ));
    }
  }
  return moving;
}

// --- overlays ---------------------------------------------------------------------
const overlays = new THREE.Group(); scene.add(overlays);
let wire = false, showBounds = false, showCollision = false, showZones = false;
async function rebuildOverlays() {
  redraw = true;
  overlays.clear();
  if (showBounds) scene.traverse((o) => { if (o.isMesh && o.visible) overlays.add(new THREE.Box3Helper(new THREE.Box3().setFromObject(o), 0xffff00)); });
  if (showCollision) {
    const c = await (await fetch('/api/compiled')).json();
    const colors = { static: 0x33ff66, kinematic: 0x33aaff, trigger: 0xff66cc };
    for (const b of c.bodies) {
      const g = c.groups.find((x) => x.id === b.group);
      const gm = new THREE.Matrix4().fromArray(g.world);
      for (const s of b.shapes) {
        const geom = s.type === 'box' ? new THREE.BoxGeometry(...s.size) : s.type === 'sphere' ? new THREE.SphereGeometry(s.radius, 12, 8) : new THREE.CapsuleGeometry(s.radius, Math.max(0, s.height - 2 * s.radius), 4, 12);
        const mesh = new THREE.LineSegments(new THREE.EdgesGeometry(geom), new THREE.LineBasicMaterial({ color: b.collision_group === 'interact' ? 0xffaa00 : colors[b.type] }));
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(gm).multiply(new THREE.Matrix4().compose(new THREE.Vector3(...s.position), new THREE.Quaternion(...s.rotation), new THREE.Vector3(1, 1, 1)));
        overlays.add(mesh);
      }
    }
  }
  if (showZones) {
    const palette = [0xff5555, 0x55ff55, 0x5599ff, 0xffcc33, 0xcc66ff, 0x33dddd];
    const zones = [];
    scene.traverse((o) => { const z = o.userData?.threefold?.zone; if (z && !zones.includes(z)) { zones.push(z); overlays.add(new THREE.Box3Helper(new THREE.Box3().setFromObject(o), palette[zones.length % palette.length])); } });
  }
}
function setWire(on) { redraw = true; scene.traverse((o) => { if (o.isMesh && o.parent !== overlays) for (const m of [].concat(o.material)) m.wireframe = on; }); }

addEventListener('keydown', (e) => {
  redraw = true;
  const k = e.key.toLowerCase();
  const names = Object.keys(views);
  if (/^[1-9]$/.test(k) && names[+k - 1]) { controls.enabled = false; setView(views[names[+k - 1]]); }
  if (k === 'o') controls.enabled = !controls.enabled;
  if (k === 'w') setWire((wire = !wire));
  if (k === 'b') { showBounds = !showBounds; rebuildOverlays(); }
  if (k === 'c') { showCollision = !showCollision; rebuildOverlays(); }
  if (k === 'z') { showZones = !showZones; rebuildOverlays(); }
  if (k === 'h') hud.classList.toggle('hidden');
  if (k === 'f') flashlight.visible = !flashlight.visible;
});
addEventListener('resize', () => { redraw = true; renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
renderer.domElement.addEventListener('click', (e) => {
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), camera);
  for (const h of ray.intersectObject(scene, true)) {
    for (let o = h.object; o; o = o.parent) {
      const id = o.userData?.threefold?.id;
      if (id && objects[id]) { console.log('ThreeFold:', JSON.stringify(activate(id))); return; }
    }
  }
});

// --- automation interface ------------------------------------------------------------
const frame = () => new Promise((ok) => requestAnimationFrame(() => ok()));
window.threefold = {
  async run(cmd) {
    switch (cmd.cmd) {
      case 'ping': return { ok: true, target: 'browser' };
      case 'animation': {
        try { playback.command(cmd); }
        catch (e) { return { ok: false, error:e.message }; }
        redraw = true;
        await frame(); await frame();
        const { animations } = playback.state();
        return { ok:true, clip:cmd.clip, time:animations[cmd.clip]?.time, animations };
      }
      case 'view': if (!views[cmd.name]) return { ok: false, error: `unknown view '${cmd.name}'` }; setView(views[cmd.name]); await frame(); await frame(); return { ok: true, view: cmd.name };
      case 'camera': setView({ eye: cmd.eye || cmd.position, target: cmd.target || cmd.lookAt, fov: cmd.fov, viewmodel: cmd.viewmodel }); await frame(); await frame(); return { ok: true };
      case 'activate': { const r = activate(cmd.object); while (animate(1 / 60)) await frame(); await frame(); return r; }
      case 'settle': while (animate(1 / 60)) await frame(); return { ok: true };
      case 'flashlight': {
        if (beam) { const on = cmd.on ?? beam.intensity === 0; beam.intensity = on ? beamFull : 0; await frame(); return { ok: true, on }; }
        flashlight.visible = cmd.on ?? !flashlight.visible; await frame(); return { ok: true, on: flashlight.visible };
      }
      case 'state': {
        // every object with an id publishes its world position (as the game does), so
        // pose assertions (animation, skinning) check Three.js itself on this target
        const out = {}, morphs = {};
        scene.updateMatrixWorld(true);
        scene.traverse((o) => {
          const id = o.userData?.threefold?.id;
          if (!id) return;
          out[id] = { position: o.getWorldPosition(new THREE.Vector3()).toArray() };
          if (o.morphTargetInfluences) morphs[id] = o.morphTargetInfluences.slice();
        });
        for (const [k, r] of Object.entries(objects)) Object.assign(out[k] ||= {}, { open: r.open, t: r.t, collected: r.collected });
        return { ok:true, player:null, inventory, objects:out, morphs, ...playback.state() };
      }
      case 'lights': { const out = []; scene.traverse((o) => { if (o.isLight) out.push({ type: o.type, name: o.name, intensity: o.intensity, position: o.getWorldPosition(new THREE.Vector3()).toArray(), target: o.target?.getWorldPosition(new THREE.Vector3()).toArray(), castShadow: o.castShadow, shadowCam: o.shadow?.camera?.isOrthographicCamera ? [o.shadow.camera.left, o.shadow.camera.right, o.shadow.camera.near, o.shadow.camera.far] : undefined }); }); let casters = 0, receivers = 0; scene.traverse((o) => { if (o.isMesh) { casters += o.castShadow ? 1 : 0; receivers += o.receiveShadow ? 1 : 0; } }); return { ok: true, lights: out, casters, receivers }; }
      case 'stats': renderer.render(scene, camera); return { ok: true, draw_calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries };
      case 'overlay': showBounds = !!cmd.bounds; showCollision = !!cmd.collision; showZones = !!cmd.zones; setWire(!!cmd.wireframe); await rebuildOverlays(); await frame(); return { ok: true };
      default: return { ok: false, error: `unknown command '${cmd.cmd}' (browser preview: view, camera, animation, activate, settle, flashlight, state, stats, overlay)` };
    }
  },
};

let last = performance.now(), frames = 0;
// Three.js animation clips, played by Three.js itself (the reference the
// compiler samples): autoplay as in the game; tours hold clips at exact times
const clips = extra.animations || mod.animations || root.animations || [];
const playback = previewClips(root, clips, extra.autoplay ?? mod.autoplay ?? root.userData?.threefold?.autoplay);

// sound() emitters play as THREE.PositionalAudio / THREE.Audio (the browser may
// hold them until the first click: autoplay policy)
{
  const emitters = [];
  scene.traverse((o) => { const a = o.userData?.threefold?.audio; if (a) emitters.push([o, a]); });
  if (!studio && emitters.length) {
    const listener = new THREE.AudioListener();
    camera.add(listener);
    const loader = new THREE.AudioLoader();
    for (const [o, a] of emitters) {
      const snd = a.positional === false ? new THREE.Audio(listener) : new THREE.PositionalAudio(listener);
      if (snd.isPositionalAudio) { snd.setRefDistance(a.ref_distance ?? 1); snd.setRolloffFactor(a.rolloff ?? 1); snd.setMaxDistance(a.max_distance ?? 10000); snd.setDistanceModel(a.distance_model || 'inverse'); }
      snd.setLoop(!!a.loop); snd.setVolume(a.gain ?? 1);
      o.add(snd);
      loader.load(a.sound, (buf) => { snd.setBuffer(buf); if (a.autoplay) snd.play(); }, undefined, (e) => console.warn(`sound ${a.sound}: ${e?.message || e}`));
    }
    addEventListener('pointerdown', () => listener.context.resume(), { once: true });
  }
}

// Optimize scenery around moving parts in bundled Studio previews. Comparison
// renders and external projects keep their authored draw order and callbacks.
const bundledPreview = studio && cfg.bundled && !declaredPasses.length;
if (bundledPreview) {
  const { batchScenery } = await import('./batch.mjs');
  batchScenery(root, scene, clips);
  controls.addEventListener('change', () => { redraw = true; });
}
let rendered;
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const playing = playback.update(dt);
  const moving = animate(dt) || playing;
  if (controls.enabled) controls.update();
  if (bundledPreview && frames >= 3 && !moving && !redraw) {
    requestAnimationFrame(loop);
    return;
  }
  redraw = moving;
  if (flashlight.visible) {
    const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
    if (fl?.mount === 'chest') {
      flashlight.position.copy(camera.position);
      flashlight.position.y -= 0.30;
      dir.y = dir.y * 0.82 + 0.03;
      flashlight.target.position.copy(flashlight.position).add(dir.normalize());
    } else {
      const right = new THREE.Vector3().crossVectors(dir, camera.up).normalize();
      flashlight.position.copy(camera.position).addScaledVector(right, 0.18).add(new THREE.Vector3(0, -0.12, 0));
      flashlight.target.position.copy(camera.position).addScaledVector(dir, 5);
    }
  }
  if (viewmodels.length) placeViewmodels();
  if (declaredPasses.length) runPasses();
  else renderer.render(scene, camera);
  rendered = { ...renderer.info.render };
  if (viewmodelShown && viewmodels.length) {
    const vm = viewmodels[0].userData.threefold.viewmodel;
    vmCamera.position.copy(camera.position); vmCamera.quaternion.copy(camera.quaternion);
    vmCamera.fov = vm.fov ?? camera.fov; vmCamera.near = vm.near ?? 0.01; vmCamera.aspect = camera.aspect; vmCamera.updateProjectionMatrix();
    const auto = renderer.autoClear, shadows = renderer.shadowMap.autoUpdate, bg = scene.background;
    // keep the world's pixels (a background colour clears even without autoClear) and its shadow map
    renderer.autoClear = false; renderer.shadowMap.autoUpdate = false; scene.background = null;
    renderer.clearDepth();
    renderer.render(scene, vmCamera);
    for (const key of ['calls', 'triangles', 'points', 'lines']) rendered[key] += renderer.info.render[key];
    renderer.autoClear = auto; renderer.shadowMap.autoUpdate = shadows; scene.background = bg;
  }
  if (!hud.classList.contains('hidden')) {
    const i = rendered;
    hud.textContent = `${mod.id || 'scene'} · view ${viewName}\n${i.calls} draw calls · ${i.triangles} triangles\n1-9 views · O orbit · W wire · B bounds · C collision · Z zones · F flashlight · H hide`;
  }
  if (++frames === 3) window.threefold_ready = viewName;
  requestAnimationFrame(loop);
}
if (studio) {
  controls.enabled = q.has('orbit');
  // A generator can turn a single tap into recipe edits. A drag still
  // belongs to the orbit controls, including when it ends where it began.
  if (extra.previewPick) {
    const canvas = renderer.domElement;
    canvas.style.cursor = 'crosshair';
    let tap;
    canvas.addEventListener('pointerdown', e => {
      tap = e.isPrimary && e.button === 0 ? e : null;
    });
    canvas.addEventListener('pointercancel', () => { tap = null; });
    canvas.addEventListener('pointermove', e => {
      if (tap && Math.hypot(tap.clientX - e.clientX, tap.clientY - e.clientY) > 5) tap = null;
    });
    canvas.addEventListener('pointerup', e => {
      if (!tap || e.pointerId !== tap.pointerId) return;
      tap = null;
      const box = canvas.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera({
        x: 2 * (e.clientX - box.left) / box.width - 1,
        y: 1 - 2 * (e.clientY - box.top) / box.height,
      }, camera);
      const edits = extra.previewPick(ray.ray);
      if (edits) window.studio.onPick?.(edits, {
        eye: camera.position.toArray(), target: controls.target.toArray(), fov: camera.fov,
      });
    });
  }
  window.studio = {
    assignments: extra.assignments,
    plan: extra.plan,
    previewClip: extra.previewClip,
    pickHint: extra.pickHint,
    setView,
    replay() { playback.command({ clip: extra.previewClip }); },
    spriteSheet: mod.spriteSheet && (() => mod.spriteSheet(params)),
    views: Object.keys(views0).length ? Object.keys(views0) : Object.keys(views),
    view(name) { if (Object.hasOwn(views, name)) setView(views[name]); },
    orbit(on) { controls.enabled = on; },
    wire(on) { setWire((wire = on)); },
    stats() { return { ...rendered }; },
    async glb() {
      const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
      // Use a shallow copy so the stage is excluded without interrupting the live preview.
      let model = root;
      if (stageFrame) {
        model = root.clone(false);
        model.children = root.children.filter(o => !o.isThreeFoldStage);
      }
      const data = await new GLTFExporter().parseAsync(model, { binary: true, animations: clips, onlyVisible: true });
      return new Blob([data], { type: 'model/gltf-binary' });
    },
  };
}
if (q.get('hud') !== '1') hud.classList.add('hidden');
requestAnimationFrame(loop);

// Declared passes (export const passes), drawn as the game draws them: each into its target
// (null: the screen), with its clears; a material pass is a full-screen quad; `once` passes
// draw on the first frame (and again when their target is resized).
function declaredSize(t) {
  const s = t.userData?.threefold?.size;
  if (!s) return null;
  const share = [].concat(s.share), round = [].concat(s.round ?? 'floor');
  const sx = share[0], sy = share[1] ?? share[0], rx = round[0], ry = round[1] ?? round[0];
  return [Math.max(1, Math.round(Math[rx](innerWidth * sx))), Math.max(1, Math.round(Math[ry](innerHeight * sy)))];
}
const passDone = new Set();
const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const quadScenes = new Map();
function runPasses() {
  const auto = renderer.autoClear;
  renderer.autoClear = false;
  const color = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
  declaredPasses.forEach((p, i) => {
    if (p.target) {
      const size = declaredSize(p.target);
      if (size && (p.target.width !== size[0] || p.target.height !== size[1])) {
        p.target.setSize(size[0], size[1]);
        declaredPasses.forEach((o, j) => { if (o.target === p.target) passDone.delete(j); });
      }
    }
    if (p.once && passDone.has(i)) return;
    renderer.setRenderTarget(p.target || null);
    if (p.clear?.color) { renderer.setClearColor(new THREE.Color().setRGB(p.clear.color[0], p.clear.color[1], p.clear.color[2], THREE.LinearSRGBColorSpace), p.clear.color[3]); renderer.clear(true, false, false); }
    if (p.clear?.depth !== false) renderer.clearDepth();
    if (p.material) {
      if (!quadScenes.has(p)) { const qs = new THREE.Scene(); const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), p.material); m.frustumCulled = false; qs.add(m); quadScenes.set(p, qs); }
      renderer.render(quadScenes.get(p), quadCamera);
    } else if (p.scene === 'main' || !p.scene) {
      const bg = scene.background;
      if (p.clear && Object.hasOwn(p.clear, 'color')) scene.background = null;  // explicit null preserves earlier passes
      renderer.render(scene, camera);
      scene.background = bg;
    } else {
      renderer.render(p.scene, p.camera === 'main' || !p.camera ? camera : p.camera);
    }
    passDone.add(i);
  });
  renderer.setRenderTarget(null);
  renderer.setClearColor(color, alpha);
  renderer.autoClear = auto;
}
