# Authoring Guide

ThreeFold scenes and assets are standard JavaScript or TypeScript modules that build a `THREE.Object3D` tree. Three.js runs at build time in Node and in the optional browser preview. ThreeFold compiles the scene graph into native Defold meshes, models, collections and Lua resources.

## Conventions

- **Units are meters.** Right-handed coordinate system, **+Y up**, front faces **+Z**.
- **Asset origin:** on the floor (`y = 0`) at the center of the footprint.
- **Rotations:** `builder()` helpers take **degrees** (`b.at(pos, 90, fn)` turns around Y); plain Three.js objects use radians as usual.
- **Colors:** authored in sRGB (`0xc29a6b`, `new THREE.Color(...)`). Shaders light in linear space with ACES tone mapping.
- **Determinism:** always use `rng(seed)` from `threefold/authoring` so the same source, parameters, and seed produce byte-identical IR.
- **Stable IDs:** give every gameplay-relevant object a stable `id` (`[A-Za-z0-9_]+`).
- **Share materials:** instantiate each `MeshStandardMaterial` once and reuse it. Static geometry batches per `(material, zone, motion group)`.

## Instanced meshes

Ordinary meshes can [share geometry automatically](instancing.md#automatic-sharing).
For effects that appear and disappear, set `instances: 'pool'` on a named
`InstancedMesh` and [acquire slots](instancing.md#reuse-pool-slots) in TypeScript.
For an object with its own script and collision, mark a rigid group with
`spawnable: { capacity: 24 }` and [spawn copies](spawning.md) as needed.

Use `THREE.InstancedMesh.setMatrixAt()` and `setColorAt()` while building a scene.
Compatible opaque Standard and Physical materials share one indexed shape
across copies. The Defold Model receives a transform and tint per copy.
Tints multiply enabled vertex colors in linear space and preserve vertex alpha.

Run `bin/threefold inspect scenes/instances.js --json` and check `instancing`.
Look for `model`, `expanded-static` or `expanded-shader`. The report explains
each fallback. Set `mesh.userData.threefold = { id: 'bars', instances: 'dynamic' }`
to require editable copies, or `instances: 'expanded'` to force the original
baked path. The default is `'auto'`. See [GPU instancing](instancing.md) for
eligibility, TypeScript controls, storage and frame costs.

Compare the [five bars](../scenes/instances.js) with
`bin/threefold compare scenes/instances.js --views palette`.

## Source module exports

A source file default-exports `(params) => THREE.Object3D` (or an `Object3D` directly), and may also export:

- `id`: stable scene/asset identifier.
- `description`: human/agent description (shown by `list assets`).
- `params`: typed parameter schema (`--set key=value`).
- `views`: named cameras `{ name: { eye, target, fov } }`.
- `player`: first-person player config `{ spawn: { position, yaw }, fov, flashlight, script, props }`.
- `lighting`: optional lighting overrides.
- `bindings` maps keys, mouse, wheel, touch and gamepad inputs to [named actions](scripting.md#scene-input-bindings).
- `display` controls HTML5 scaling and [responsive layouts](components.md#responsive-layouts).
- `saveKey` names the [save file](scripting.md#saving-progress) for persistent objects. Supply a string or a function of the resolved parameters.
- `tours` maps each walkthrough name to its steps or to a function of the resolved parameters that returns the steps.
- `animations` / `autoplay`: `THREE.AnimationClip[]` and clips to start on launch.
- `stage`: set `false` to disable automatic studio ground/sky staging on unlit assets.
- `passes`: declared render passes (shadow maps, render targets, post-processing); see [Custom shaders and render passes](#custom-shaders-and-render-passes).

The build function can also return `{ root, views, lighting, ... }` for settings that depend on the generated world. Export the parameter schema on the module so the CLI can validate the inputs before calling the function.

For a single interactive asset, attach a stable `id` and `script` or `interaction` directly to the returned Three.js object. ThreeFold gives that object its own Defold transform. The automatic display floor stays fixed and outside the object's picking bounds.

## Builder helpers (`threefold/authoring`)

`builder()` wraps Three.js with ergonomic, nestable local frames:

| Helper | Creates |
|---|---|
| `at(pos, rotY \| [x,y,z], fn)` | Nested local transform frame (degrees). |
| `group(name, meta?, fn)` | Named `THREE.Group` with optional `userData.threefold`. |
| `zone(id, meta?, fn)` | Spatial zone (splits batching; carries acoustics metadata). |
| `moving(id, pos, meta?, fn)` | Independent Defold game object; local origin is the pivot. |
| `box(mat, pos, w, h, d, opts)` | Box; `{ bevel, bevelSegments (1–8), solid, rotation, name, shadow }`. |
| `panel(mat, pos, w, h)` | Plane facing `+Z`. |
| `rod(mat, a, b, r, opts)` | Cylinder between two 3D points (`{ r2, segments }`). |
| `wire(mat, points, r)` | Smooth tube along a curve. |
| `loop`, `oval`, `extrude` | Torus, ellipsoid, extruded 2D outline. |
| `wall(mat, [x,z], [x,z], h, t, opts)` | Wall with door/window `openings` and collision. |
| `floor(mat, [x0,z0,x1,z1], y, t)` | Floor slab with collision. |
| `solid(size, pos)` | Invisible collision box. |
| `light(pos, color, intensity, range, opts)` | Point light in candela (`{ id, group, dynamic }`). |
| `add(obj)` | Adds any raw `THREE.Object3D` into the current frame. |

Also exported from `threefold/authoring`: `meta(obj, data)`, `rng(seed)`, `texture(path, opts)`, `canvas(w, h)`, `loadGLTF(url)`, `rig(name)`, `sound(url, opts)`, `probeGrid(opts)`, `bakeProbes(grid, root, opts)`, `functional`, and `convertThin(root)`.

## Materials, UVs, and textures

ThreeFold faithfully translates `MeshStandardMaterial` and `MeshPhysicalMaterial` (subset; clearcoat, transmission, and sheen warn) and approximates Basic, Lambert, Phong, and Toon materials.

- **Supported maps:** `map`, `normalMap`, `roughnessMap`, `metalnessMap`, `aoMap`, `emissiveMap`, `alphaMap`, `displacementMap` (baked into vertices), `bumpMap` (per-pixel in shader), `lightMap`, and `envMap` / `scene.environment` (prefiltered GGX split-sum IBL).
- **Textures:** load PNG/JPEG files with `texture('path.png', { repeat, offset, rotation })`, create procedural textures with `THREE.DataTexture`, or draw with `canvas(w, h)` (available in Node and browsers, with possible differences in font rendering).
- **Pixel art.** Set `map.magFilter = map.minFilter = THREE.NearestFilter` and `map.generateMipmaps = false` on a sprite atlas. A standard material keeps each exported slot's magnification, minification and mip filter, including when materials share an image. Channels packed into a single image share its sampler. The Defold texture profile may still build mip levels. A sampler set to `NearestFilter` or `LinearFilter` for minification reads only the base level. Use [padded sprite sheets](generators.md#draw-and-animate-a-character) to avoid resizing at build time.
- **UV projection (`userData.threefold.uv`):**
  - `'keep'` (default): keep the geometry's own UVs.
  - `'box'`: meter-scale planar UVs with U along each piece's longest side (ideal for wood grain).
  - `'world'`: world-space UVs with V up so brick, tile, and plaster courses stay continuous across walls.
- **Shadows, double-sided & weather:** set `userData.threefold.shadow = false` to skip sun shadow casting. Opaque `THREE.DoubleSide` materials render without face culling (including shadow-casting variants) without duplicating vertex buffers. Foliage materials support world-space wind displacement, per-material thin-sheet sunlight translucency (`userData.threefold.thinTransmission` in `0..1`), and per-material runtime rain wetness (`userData.threefold.rainExposure` in `0..1`).
- **Transparency:** `transparent: true` with `opacity < 1` or alpha maps draws in a separate transparent pass; `alphaTest` performs cutout rendering including shadows.

## Custom shaders and render passes

`ShaderMaterial` and `RawShaderMaterial` are translated as written: the GLSL (ES 1.00 or 3.00) runs in Defold, and the browser preview runs it unchanged, so `compare` checks it.

- **Built-ins:** `modelMatrix`, `viewMatrix`, `projectionMatrix`, `modelViewMatrix`, `normalMatrix`, `cameraPosition`, the standard attributes and any custom attribute; `defines` and the macros Three.js adds (`USE_INSTANCING`, `USE_SKINNING`, `DOUBLE_SIDED`, …).
- **Uniforms and samplers:** numbers, vectors, colours, matrices and arrays; 2D textures, `sampler2DArray` (`DataArrayTexture`), `sampler2DShadow` (a render target's depth), and the textures of declared passes. Change them from scripts with `setUniform`; tours assert them.
- **Shader texture filtering.** The Defold texture profile generates mipmaps. Each 2D or array sampler keeps its own magnification, minification and mip level filters, even when two samplers share the same image. For an oblique surface such as a building facade, use `texture.generateMipmaps = true`, `texture.magFilter = THREE.LinearFilter`, `texture.minFilter = THREE.LinearMipmapLinearFilter` and `texture.anisotropy = 4`. ThreeFold also passes anisotropy through with `THREE.NearestMipmapLinearFilter`. The device limits the effective value. Declared render targets use a single level.
- **Meshes:** instanced meshes, skinned meshes (Three.js's skinning chunks), `customDepthMaterial` for shadows. A mesh with a translated material keeps its own object space.
- **Not translated:** Three.js lighting chunks (`lights: true`), struct uniforms, `onBeforeRender`.

**Declared passes** replace what Three.js code does each frame with `setRenderTarget()` and `render()`:

```js
export const passes = [
  { name: 'sun', scene: casters, camera: sunCamera, target: shadowMap, once: true },  // a shadow map, drawn once
  { name: 'world', scene: 'main', target: hdr, clear: { color: [0, 0, 0, 1] } },     // the scene from the view's camera
  { name: 'finish', material: finishMaterial, target: null },                          // a full-screen pass to the screen
];
```

- A `target` is a `WebGLRenderTarget` (`null` is the screen; the last pass must draw there). Its `texture`, `textures[k]` and `depthTexture` are sampled by any ShaderMaterial uniform. Size it relative to the window with `rt.userData = { threefold: { size: { share: 0.5, round: 'floor' } } }`. `HalfFloatType` and `FloatType` targets stay HDR.
- `scene` is `'main'` or an Object3D drawn only by that pass, with its own `camera`. `material` draws a full-screen quad. `once: true` draws on the first frame only. `MeshDepthMaterial` is translated for depth passes.
- To request 4× MSAA, set `samples: 4` on a color render target. Defold chooses a supported sample count, which can be one on HTML5. A depth buffer for depth testing works with MSAA. Metal cannot resolve a shader-readable `depthTexture` through this path.
- With `samples: 4` and a `depthTexture`, ThreeFold draws the main scene at four subpixel offsets when the pass clears color and depth, writes a single color attachment and is the only writer to that target. Each draw uses the same depth texture format to keep depth precision consistent across distant surfaces. ThreeFold averages color before post-processing and keeps the first sample’s depth for later shaders. This approximates MSAA at the cost of four world draws and four extra render targets. Use `samples: 0` for a single draw. Other multisampled passes with a `depthTexture` use one sample and emit a warning.
- Uniform values that follow the camera keep their compile-time values.

References: `scenes/shaders.js`, `scenes/passes.js` (a shadow map, an HDR target and a finish pass), and `scenes/swingverse_city.js` (a production city drawn through 13 passes). Full details are in [AGENTS.md](../AGENTS.md).

## Lighting and light probes

Built-in materials use the Three.js ACES filmic curve and sRGB transfer
functions by default. Lit, shared, skinned, morph and unlit surfaces use
the same color transform. Custom shaders still control their own output.
To compare the original Narkowicz fit, export
`const lighting = { toneMapping: 'legacy' }`. The browser reference always
uses Three.js. The [probe comparison](roadmap.md#light-probe-interpolation)
measures the effect on a lit room.

- The first `DirectionalLight` becomes the sun with a 2048² PCF shadow map by default. A wide backdrop can leave very few shadow texels for the playable area. Set `export const lighting = { shadows: { center: [0, 1, 0], radius: 36 } }` to cover a 72 m square centred on the roof in After Hours. The browser preview and Defold use the same world-space centre and positive radius in metres. Leave room for long shadows and moving objects. Omit the setting to frame the scene automatically, or set `shadows` to `false` to disable sun shadows.
- **Ambient:** `AmbientLight` and `HemisphereLight` become a sky/ground hemisphere fill.
- **Point & Spot lights:** packed into a float texture with a 3D world-space light grid (up to 128 lights per cell). Always set `distance` so cells stay compact. The built-in flashlight can use a separate shadow map. Ordinary point and spot lights do not cast shadows. Lights inside moving objects update their position and grid cells every frame.
- **Light probes** — `bakeProbes(grid, root, { samples, bounces, exclude })` traces rays on the CPU and stores indirect diffuse lighting as L2 spherical harmonics. Pass a grid created with `probeGrid()` or a single `THREE.LightProbe`. Inside a grid, Three.js and Defold use [trilinear interpolation](roadmap.md#light-probe-interpolation) to blend up to eight neighboring probes.

## glTF, animation, rigs, skinning, and morphs

- **glTF/GLB:** load with `await loadGLTF(new URL('./model.glb', import.meta.url))` (PNG/JPEG textures; no WebP/KTX2/Draco/meshopt). Validate and normalize third-party models with `threefold normalize model.glb --width 1.0 --pivot bottom-center`.
- **Animation clips:** attach `THREE.AnimationClip[]` to `root.animations` or export `animations`. ThreeFold samples each clip with Three.js’s `AnimationMixer` at build time. Samples are spaced at most 1/30 second apart and include the exact endpoint. Defold interpolates between samples with linear interpolation and quaternion slerp. Use unique clip names and [animation events](scripting.md#animation-events) for gameplay cues. A clip can carry markers even without any transform tracks.
- **Rigs:** `rig('drone')` creates named joints with stable IDs and `rig.bake(name, duration, update, { rate, loop, events })` bakes procedural motion into clips with runtime `animation_event` callbacks.
- **Skinned meshes:** `THREE.SkinnedMesh` skins on the GPU (up to 64 bones, 4 weights/vertex; opaque only).
- **Morph targets:** GPU delta-texture blending for up to 64 targets per mesh (works before skinning too; opaque only).
- **Points, Lines, Sprites:** drawn unlit as in Three.js, or converted to static lit geometry with `convertThin(root)`.

## First-person viewmodels and sound

- **Viewmodels:** mark a top-level camera-space group (`-Z` forward, `+Y` up) with `userData.threefold.viewmodel = { fov, near }`. Rendered after the world with depth cleared so it never clips into walls; lights inside it illuminate the world.
- **Sound:** place `.wav` (16-bit PCM) or `.ogg` (Vorbis) emitters with `sound(url, { id, loop, autoplay, volume, refDistance, distanceModel, positional })`. Positional sounds attenuate and pan from the camera each frame.

## Reusable generators

Import a generator in scene code and pass ordinary Three.js objects to your builder. The [Studio and generators guide](generators.md) covers deterministic plans, parameter editing, GLB export and an optional [AstrobotanyJS](generators.md#optional-astrobotanyjs-integration) adapter for static and animated plants.

A scripted object can set `object.userData.previewHidden = true` to hide an initially inactive effect or alternate HUD in the Three.js preview. The compiler still emits it for Defold. Use `setEnabled` from the TypeScript script to set its actual initial state.

## Functional contracts (graybox-first)

Use `functional.door`, `functional.drawer`, `functional.cabinet`, and `functional.item` when you want behaviour (collision, pivot, travel, interaction box, persistence) owned by a contract with swappable art:

```js
import * as THREE from 'three';
import { functional } from 'threefold/authoring';

const door = functional.door({ id: 'door', width: 0.86, height: 2.03, thickness: 0.04, hinge: 'left', swingDegrees: 95 });
const panel = new THREE.Mesh(new THREE.BoxGeometry(0.86, 2.03, 0.04),
  new THREE.MeshStandardMaterial({ color: 0x956542 }));
panel.geometry.translate(0, 2.03 / 2, 0);
door.setVisual(panel);
export default door.root;
```

Run `threefold tour <scene> --visual graybox` on a playable scene with tours to test pure gameplay geometry, and `threefold compare <scene> --behavior` to prove graybox and final art behave identically.
