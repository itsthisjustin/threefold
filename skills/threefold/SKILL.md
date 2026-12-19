---
name: threefold
description: Build, compile, and verify 3D native Defold games using Three.js scenes and TypeScript gameplay scripts via the ThreeFold CLI. Use when creating or editing ThreeFold scenes, assets, gameplay scripts, tours, or scaffolding a new ThreeFold game project.
---

# ThreeFold

ThreeFold compiles **Three.js** worlds (geometry, PBR materials, lights, light probes, glTF, animations, rigs, skinning, morph targets, sound, viewmodels) and **TypeScript gameplay scripts** into native **Defold** resources, then verifies them headlessly from the command line (HTML5 + native desktop builds, browser vs Defold visual diffs, scripted gameplay tours, and deterministic input replays).

Three.js, Node, and TypeScript are development tools only. Nothing from them runs in the shipped game except the Lua compiled from your scripts.

## Game source

Build the world in Three.js (JS or TS). Write all new game behavior in TypeScript,
including input, camera behavior, menus, HUD, saves and level flow. Use
`defineScript` from `threefold/runtime` and attach the entry point through
`userData.threefold.script` or `player.script`. Paths are relative to the scene.
Use supported Defold APIs from TypeScript.

Do not handwrite game Lua, Defold `.script`, `.gui_script` or `.render_script`
files, replace the SDK host, patch generated resources or bypass script compilation.
This applies even when a game already has a custom Lua host. Keep legacy behavior
working and identify the integration needed to run TypeScript before adding features.

If a capability is missing, describe the gap. When SDK changes are in scope,
implement reusable support in the SDK with a test and expose it to game authors.
Otherwise report the limitation before taking a native approach. Keep engine Lua
and shader implementation in the SDK unless the user explicitly requests a custom host.

Build a complete game with `threefold build` from the game root. Declare the
scene and title in `threefold.config.ts`. Use scene scripts by default.
Configure HUD, assets, input and effects there as needed. A custom TypeScript
`main` replaces player and object script dispatch. Let the SDK generate the
collection and resources. See `docs/components.md` in the SDK.

For a project that already owns a Defold collection, use `buildComponents`
from `threefold/components` for TypeScript game and GUI entry points.
See `docs/components.md` in the SDK checkout. Verify these callbacks in the
actual project bundle. Scene validation only covers scene scripts.

For scene scripts, run `threefold validate <scene> --json` and check the expected entry points in
`scripts`. Built-in scripts alone can pass validation. Prove the behavior with a
tour in Defold.

## Finding the CLI

Run `threefold` if linked on `PATH` (via `npm link` in the ThreeFold repo or `npx threefold` inside a scaffolded project), or invoke `<THREEFOLD_ROOT>/bin/threefold` directly. Use `--json` with commands such as `validate`, `inspect`, and `tour`. Help and preview messages are text.

Exit codes: `0` ok, `1` invalid or failed, `2` usage error, `3` build or capture failed, `4` environment problem (run `threefold doctor`).

## Starting a new project

To scaffold a standalone game project outside the ThreeFold repo:

```bash
threefold init my-game  # Bellwether by default. See threefold list quickstarts.
cd my-game
npm install
npx threefold doctor
npm run render
npm run tour
npm run play
```

If `.threefold/NEXT.md` exists in an existing project, read it first and run `threefold checkpoint verify` before making changes.

## The development loop

1. **Check toolchain (once):** `threefold doctor` (all checks must say `[ok]`).
2. **Validate & inspect:** `threefold validate <scene>` and `threefold inspect <scene>` (batches, motion groups, collision, interactive objects, views, tours).
3. **Render & look:** `threefold render <scene> --views all` — **always open and inspect the output PNGs** (`artifacts/<id>/defold/*.png` or `--output dir`). A passing build is not visual success.
4. **Compare against Three.js:** `threefold compare <scene>` (writes `comparison.html` with slider, diff image, and pixel stats; choose `--max` and `--max-changed` thresholds for the scene).
5. **Prove gameplay with tours:** `threefold tour <scene> --tour all` (runs each tour in a fresh game; `--target defold` for HTML5 headless Chromium, `--target native` for macOS desktop bundle).
6. **Compare gameplay:** Run `threefold compare <scene> --behavior` before `evidence` to populate its art substitution check.
7. **Verify the preview build:** `threefold verify-build <scene>`, `threefold evidence <scene>`, and `threefold checkpoint save <scene>`.

Discover live schemas and registered assets anytime:
- `threefold help`
- `threefold schema metadata`
- `threefold list assets`
- `threefold describe <asset-id>`

## Authoring conventions

- **Units are meters.** Right-handed, **+Y up**, front faces **+Z**, asset origin on the floor at the center of its footprint.
- **Rotations:** `builder()` helpers use **degrees** (`b.at(pos, 90, fn)`); raw Three.js objects use radians.
- **Colors:** sRGB (`THREE.Color` / hex); renderers light in linear space with ACES tone mapping.
- **Determinism:** always use `rng(seed)` from `threefold/authoring` for procedural variation.
- **Stable IDs:** give every gameplay-relevant object a stable `id` (`[A-Za-z0-9_]+`).
- **Share materials:** create each `MeshStandardMaterial` once and reuse it (static meshes batch per material + zone + motion group).
- **Bevel edges:** `b.box(mat, pos, w, h, d, { bevel: 0.004 })` (supports up to 8 bevel segments via `bevelSegments`).
- **Never hand-edit** `generated/`, `preview/main/render/`, or `preview/main/generated/`.

## Source module structure

A scene or asset file default-exports `(params) => THREE.Object3D` (or an `Object3D`), and may export `id`, `description`, `params`, `views`, `player`, `lighting`, `tours`, `animations`, `autoplay`, `stage`, `passes`.

```js
import * as THREE from 'three';
import { builder } from 'threefold/authoring';

export const id = 'my_scene';
export const player = { spawn: { position: [0, 0.01, 2], yaw: 0 }, fov: 70 };
export const views = { overview: { eye: [2.5, 2.2, 3.2], target: [0, 0.8, 0], fov: 45 } };

export default function myScene() {
  const b = builder();
  const floor = new THREE.MeshStandardMaterial({ color: 0x8b7e74, roughness: 0.85 });
  const wood = new THREE.MeshStandardMaterial({ color: 0xc29a6b, roughness: 0.72 });

  b.floor(floor, [-3, -3, 3, 3], 0, 0.1);
  b.moving('crate_lid', [0, 0.4, -0.2], {
    interaction: { type: 'hinge', axis: [1, 0, 0], angle: -100, pivot: [0, 0, 0] },
  }, () => b.box(wood, [0, 0.015, 0.2], 0.62, 0.03, 0.42, { bevel: 0.006 }));

  const sun = new THREE.DirectionalLight(0xfff5e4, 2.4);
  sun.position.set(4, 7, 5);
  b.add(sun);
  b.add(new THREE.HemisphereLight(0xdbe8ff, 0x4a4035, 0.6));
  return b.root;
}
```

### Key `threefold/authoring` helpers

- `builder()`: `at`, `group`, `zone`, `moving`, `box`, `panel`, `rod`, `wire`, `loop`, `oval`, `extrude`, `wall`, `floor`, `solid`, `light`, `add`.
- `meta(obj, data)`: merges into `obj.userData.threefold`.
- `rng(seed)`: `float`, `range`, `int`, `pick`, `chance`, `child`.
- `texture(path, opts)` & `canvas(w, h)`: Node + browser compatible textures.
- `loadGLTF(url)`: loads `.glb`/`.gltf` via `GLTFLoader` (PNG/JPEG images only; no WebP/KTX2/Draco/meshopt).
- `rig(name)`: named joint hierarchy + `rig.bake(clip, duration, update, { rate, loop, events })`.
- `sound(url, opts)`: positional or non-positional `.wav`/`.ogg` audio emitters.
- `probeGrid(opts)` + `bakeProbes(grid, root, opts)`: CPU raytraced L2 SH light probes.
- `functional.door|drawer|cabinet|item`: behaviour-owning contracts with swappable visuals (`--visual graybox` vs `final`).
- `convertThin(root)`: converts `Points`/`Lines`/`Sprites` into static lit geometry if collision/shadows are needed.

### Custom shaders and render passes

- `ShaderMaterial` / `RawShaderMaterial` GLSL is translated as written (built-in matrices and attributes, `defines`, instancing, skinning chunks, `sampler2DArray`, `sampler2DShadow`). Set uniforms from scripts with `setUniform`; assert them in tours with `uniforms`.
- `export const passes = [{ name, scene: 'main' | Object3D, camera, target: WebGLRenderTarget | null, clear, once } | { name, material, target }]` declares shadow maps, render targets and post-processing. Shaders sample the targets' textures. The last pass draws to the screen (`target: null`). Size a target relative to the window with `rt.userData = { threefold: { size: { share, round } } }`.
- Not translated: Three.js lighting chunks (`lights: true`), struct uniforms, multisampling, uniforms that follow the camera (compile-time values). References: `scenes/shaders.js`, `scenes/passes.js`.

### Important `userData.threefold` fields

- `id`, `zone`, `persistent`, `shadow` (`false` disables sun shadow casting)
- `thinTransmission` (`0..1` on a material: opt-in diffuse sunlight translucency for cutout foliage), `rainExposure` (`0..1` on a material: opt-in runtime wetness response); opaque `THREE.DoubleSide` renders without face culling or geometry duplication
- `motion: 'independent'` (automatic if `script`, `interaction`, `collectible`, `container`, or `inspectable` is set)
- `collision`: `{ type: 'box'|'sphere'|'capsule'|'compound'|'bounds', ... }`, optional `trigger: true`
- `script`: `'./scripts/foo.ts'` (relative to scene file) or `'threefold:<name>'`, plus `props: { ... }`
- `uv`: `'keep'` (default), `'box'` (meters, U along long side), or `'world'` (continuous brick/tile/plaster courses)
- `viewmodel`: `{ fov, near }` on a top-level camera-space group (`-Z` forward, `+Y` up)

## Gameplay scripts (TypeScript → Lua)

Scripts are type-checked against `@ts-defold/types` and `threefold/runtime`, then compiled with TypeScriptToLua targeting Lua 5.1.

```ts
import { defineScript, emit, setLight } from 'threefold/runtime';

export default defineScript<{ light: string; intensity: number }, { on: boolean }>({
  persist: ['on'],
  init(self) {
    self.state.on = false;
    setLight(self.props.light, 0);
  },
  onUse(self) {
    self.state.on = !self.state.on;
    setLight(self.props.light, self.state.on ? self.props.intensity : 0);
    emit(self, self.state.on ? 'lamp_on' : 'lamp_off');
    return self.state.on ? 'on' : 'off';
  },
});
```

- **Hooks:** `init`, `onLoad`, `update(self, dt)`, `onUse`, `onMessage(self, message, data, from)`, `onInput(self, actionId, action)`, `onDefoldMessage(self, messageId, message)`.
- **Runtime API:** `emit`, `save`, `object`, `objects`, `send`, `setEnabled`, `playerClearance`, `clock`, `setLight`, `getLight`, `setUniform`, `setCamera`, `setSpotlight`, `setMorph`, `getMorph`, `playAnimation`, `stopAnimation`, `seekAnimation`, `animationTime`, `playSound`, `stopSound`, `meshes`, `player`, `pick`, `rayHits`, `useObject`, `aimPoint`, `publishPlayer`, `setFlashlight`, `flashlight`.
- **Standard scripts (`threefold:<name>`):** `player`, `hinge`, `slider`, `collectible`, `switch`, `button`, `inspectable`.
- **Standard modules (`threefold/stdlib/<name>`):** `inventory`, `lock`, `moving`, `clearance`, `grid-ray`, `arc-length`, `stick`, `flashlight`.
- **Opt-in post-processing (`effects` in `threefold.config.ts`):** `scale`, `ambient_scale`, `radius`, `ao`, `bloom`, `grade`, `blur`, `sky: boolean`, `bodycam: boolean` (only enabled passes and samplers are installed).
- Scripts may import other local `.ts` files, not npm packages. Scripts run only in Defold (not the browser preview).

## Tours & verification

Export `tours = { name: [ ...steps ] }` from a scene. Each tour runs in a fresh game.

- **Steps:** `walk`, `look`, `use`, `input` (`press`, `hold`, `mouse`), `settle`, `wait`, `assert`, `screenshot`, `view`, `camera`, `player`, `interact`, `flashlight`, `animation`, `reset`, `reload`, `fps`.
- **Use `walk` + `look` + `use` (or `input`) to prove gameplay**, not `player` (teleport) or `interact` (setup/inspection only).
- **Write paired tours:** intended path, alternative path, failure cases (what must NOT work), recovery, reset, and persistence (`reload`). Break the feature on purpose once to verify the tour actually fails.

## Not implemented yet (do not invent or call)

Clearcoat/sheen/transmission maps, glTF export, WebP/KTX2 or Draco/meshopt glTF, transparent morph or skinned meshes (drawn opaque), lightmap baking, GPU WebGPU probe baking (use `bakeProbes()`), reflection probes, reverb/audio effects, `THREE.Audio` directly (use `sound()`), console bundles (require Defold licensed SDKs), running gameplay scripts in the browser preview, functional contracts beyond `door`/`drawer`/`cabinet`/`item`.
