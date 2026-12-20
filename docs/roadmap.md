# Roadmap: a Swingverse-class game

Status: proposed (2026-12-19). Nothing in this file is implemented unless a
section says so. AGENTS.md remains the reference for what exists.

## Why

ThreeFold's goal is that a coding agent can build, in Three.js and
TypeScript, the kind of game that today ships only as a Three.js browser
game, and ship it natively through Defold. The yardstick is
[swingverse](https://github.com/earthtojake/swingverse) (MIT): an open-world,
third-person rope-swinging game in a procedurally generated, painted city.

Measured against it (December 2026), the world pipeline is ready (geometry,
lighting, collision, skinning, sound, GUI, tours). Five things are missing,
ordered by how hard they block:

| # | Gap | Today |
|---|---|---|
| R1 | Custom shaders and post passes | `ShaderMaterial` is a hard error (`packages/scene/normalize.mjs:114`); no way to set uniforms from scripts or declare offscreen passes; `stdlib/postfx` is a fixed pipeline wired by hand and absent from the browser preview |
| R2 | A world larger than one load | the whole scene is one collection, loaded at start |
| R3 | Things that move in numbers | `InstancedMesh` is expanded into static geometry |
| R4 | A procedurally posed character and a rope | one clip at a time, no blending, no bone control, no geometry a script can reshape |
| R5 | A third-person player | the standard player is first-person only |

Swingverse is the yardstick, not the deliverable: ThreeFold does not port
it. The deliverable is a benchmark scene of our own (below) that exercises
every gap, so that each milestone has a test that can fail.

## The benchmark scene: `scenes/rooftops.js`

Grows with each milestone; each milestone's exit criteria are tours and
comparisons on it.

- **City:** two crossing streets of towers (24 towers, 12-60 m tall) built
  by a seeded generator in `assets/city/`, plus a far ring of 200 towers
  that only exists to need streaming and distant detail (R2).
- **Look:** one painted surface material on every building (patterns in
  world space, brush noise, banded light) and an ink-and-paper post pass
  (edges from depth and normals, paper grain, colour offset) (R1).
- **Life:** 300 walkers on the pavements and 40 cars on the streets (R3).
- **Player:** a rigged character, third person, with run, jump, swing and
  land clips blended by speed, hands placed by IK on the rope, and a rope
  from hand to anchor (R4, R5).
- **Tours:** `swing` (cast at an anchor, the arc carries the player onto
  the opposite roof), `corner` (a swing round a tower corner), `fall`
  (miss, fall, land and roll), `cross` (run the length of the city: chunks
  load and unload within budget), `crowd` (walkers move and avoid the
  player), plus a `reset`/`reload` pair.

## R1: custom shaders and post passes

The first milestone, because without it no game with a look of its own can
be built.

**Progress (2026-12-19, branch `r1-shaders`).** Path A's core is
implemented: `ShaderMaterial` and `RawShaderMaterial` are translated
(`packages/compiler/glsl.mjs`), drawn by generated Defold materials under
render-state tags, and set from scripts with `setUniform`. Meshes keep their
object space (each is its own game object; `userData.threefold.space =
'world'` on the material opts back into merging). Evidence:
`scenes/shaders.js` compares at 0.3% of pixels changed (front and side), the
`recolor` tour passes on HTML5 and natively, `tests/shaders.test.mjs`
(7 tests). Swingverse's assembled `wash` shader translates with no errors
and builds with bob for HTML5 and macOS (usampler2D, sampler2DArray,
sampler2DShadow and uniform arrays accepted); it isn't rendered yet, since it
needs its data textures and its own shadow passes. Not done: hooks (path B),
declared passes and post, render-target and non-2D textures.

Since: tours assert uniforms (`uniforms: { id: { name: value } }`, reset
restores them; `threefold.runtime.shaders`), and the translator no longer
rewrites the author's code (aliases and globals filled in `main()`), so
names shadowed by locals or parameters keep GLSL's scoping. Shadows follow
Three.js: a mesh casts from its positions, or through a translated
`customDepthMaterial` (drawn in the shadow passes with an identity view and
the light's matrix as the projection), which is what carries displacement.
Skinning chunks: the pure Three.js chunks are included, and the skinning ones
read ThreeFold's bones on a SkinnedMesh (`scenes/skinning.js --set
material=shader`). Those four are the only chunks Swingverse includes; its
skinned player shader (`src/player/layers.js`, 29 uniforms, 7 samplers)
now translates with no errors and builds with bob for HTML5 and macOS.
`scenes/silk_ink.js` renders that shader, verbatim, on a figure built at
Rook's proportions with the vertex data it reads (part kinds, dyes, face
coordinates in millimetres, drift weights): the painted face, hair, hood,
back print, denim and rim light match Three.js (`compare --tour pose`: 0.3
to 1.4% of pixels changed). It found one translator bug: `cameraPosition`
in the vertex stage read zero (Defold gives a user constant declared in both
stages to one only); the vertex stage now derives it from the view matrix.
Still missing for Swingverse's look: its solar shadow maps (offscreen
passes) and the final `finish.frag` pass.

**Swingverse's city renders in Defold (2026-12-19).** His own code builds it:
`tools/swingverse/bake.mjs` runs `makeStage()` and `island()` in Node (his
workers on worker_threads, Skia for his canvases, Vite `?raw` imports by a
module hook), runs his per-frame ticks from one camera, and writes the view.
`scenes/swingverse_city.js` rebuilds the Three.js objects (InstancedMeshes
included) and ThreeFold translates them: 765k triangles, 28 materials, the
`wash` family, trees, signs, lamps, sky. `compare --views shot`: 0.3% mean,
0.1% of pixels changed. What it took in the translator: texture arrays
(stacked layers), `#if` resolved with the macros Three.js defines, instanced
meshes under shaders (`instanceMatrix`, `instanceColor`, instanced
attributes per vertex), `gl_VertexID`/`gl_InstanceID` as streams (his trees
place vertices from a texture), and `LessEqual` depth (his sky sits on the
far plane). Half-float attributes (`Float16BufferAttribute`, which his
facades use) are decoded as the GPU reads them. Still missing: his look is
exposed and toned by `finish.frag` over an HDR target with a bloom pyramid and a
light-scatter pass; that is the next item, declared passes.

**His whole frame, as declared passes (2026-12-19).** `export const passes`
(see AGENTS.md) is implemented in Three.js's own terms: a list of
`{ scene | material, camera, target: WebGLRenderTarget | null, clear, once }`,
which the generated `main/generated/passes.lua` drives in the render script
(targets sized from the window, sampled by uniform name, pass-tagged
materials) and the browser preview runs with WebGLRenderer. The bake now
records one call of his own `render()` (a recording renderer) and writes
his 13 passes and 12 targets; shadow casters are the triangles that can
shade something in view. In the translator: `sampler2DShadow` (four-tap
bilinear LessEqual), several outputs in location order (GLSL 1.40 has no
layout), `MeshDepthMaterial`, null samplers. `scenes/swingverse_city.js`:
`compare --views shot` 0.5% mean, 0.3% of pixels above 10% error, with his sun
shadows, mirror, bloom, shafts and finish. Reference: `scenes/passes.js`
(0.0%). Not yet: passes changed from scripts, camera-following uniforms
(his finish's `invProj` and `world` are baked for the view) and hardware MSAA
with shader-readable depth. The Manhattan pass uses four offset draws with
consistent depth precision and averages HDR color before bloom. Later passes read the first draw’s depth.
Its wall samplers retain 4× anisotropy, including the stacked texture array.

### Two paths

- **A. Translate `ShaderMaterial` as written** (the main path). Most of a
  custom shader is ordinary GLSL that converts to Defold's GLSL
  mechanically. This is what porting an existing Three.js game needs, and
  `compare` stays meaningful because both renderers run the author's own
  GLSL.
- **B. Hooks into ThreeFold's own shader**, for authors who want
  ThreeFold's lighting, shadows, light grid and probes and only change part
  of it (a toon ramp, a pattern). Small GLSL functions inserted into both
  ThreeFold's Defold shader and Three.js's MeshStandardMaterial.

What neither path can do automatically is the **JavaScript that drives a
shader**: uniforms set every frame, and the offscreen passes it reads.
That code doesn't ship. It becomes scripts (`setUniform`) and declared
passes (below).

Swingverse checks the split (December 2026). Its 916 lines of GLSL
(`src/render/wash.vert`, `wash.frag`, `finish.frag` and others) include
only Three.js's skinning chunks, never set `lights: true`, and compute their
own sun, six nearest lamps and shadows from their own uniforms. What can't
translate is around them: `src/render/light.js` picks the six nearest lamps
in a JavaScript loop each frame, and `finish.frag` reads textures
(`depths`, `shafts`, `reflected`, `aura1`-`aura4`) that JavaScript renders in
earlier passes.

### Path A: translating `ShaderMaterial`

**Converted mechanically:**

| Three.js | Defold |
|---|---|
| GLSL ES 1.00/3.00, `attribute`/`varying`, `gl_FragColor`, `texture2D` | `#version 140`, `in`/`out`, a declared output, `texture` |
| `modelMatrix`, `viewMatrix`, `projectionMatrix`, `modelViewMatrix`, `normalMatrix`, `cameraPosition`, `isOrthographic` | `mtx_world`, `mtx_view`, `mtx_proj` and derived values computed in the generated prologue; `cameraPosition` as a constant the render script sets |
| `position`, `normal`, `uv`, `uv1`, `color` | the buffer streams ThreeFold already writes |
| custom attributes (`geometry.setAttribute('pigmentKey', …)`) | extra streams in the `.buffer`, declared as material attributes |
| `uniforms` (float, vec2-4, Color, mat3/4, arrays) | material constants packed into `vec4`s, inside Defold's uniform blocks; initial values from the material |
| sampler uniforms (`Texture`, `DataTexture`, `CanvasTexture`) | samplers, exported as ThreeFold exports textures today |
| `#include <skinning_*>`, `<morph*>` | ThreeFold's existing skinned and morph programs |
| `transparent`, `side`, `depthWrite`, `depthTest`, `blending` | render predicates and the render script's state (a per-material tag) |
| `defines` | `#define` lines |

Shadows: a translated material casts into the sun's shadow map with a
generated depth program built from the author's vertex shader (so vertex
displacement shadows correctly), or from `customDepthMaterial` when the
author gives one. It receives the sun's shadow only if it samples it; a
shader with its own lighting has its own shadows.

**Rejected with a message naming the material and the fix:**
`lights: true` and other `#include <…>` chunks (they need Three.js's
renderer state; use Path B), `onBeforeCompile` on a built-in material
(the patched source is Three.js chunks; use Path B), WebGL features Defold
lacks on a target (checked per target, see Open questions).

**Not detectable, so documented:** uniforms changed by JavaScript at run
time, `onBeforeRender`, per-mesh uniform values. They compile with their
initial values; the game sets them from scripts.

**Batching:** meshes sharing one `ShaderMaterial` batch as today. A mesh
whose uniforms must differ from its batch's needs its own material (or
`motion: 'independent'`).

### Path B: hooks into ThreeFold's shader

```js
import { surfaceMaterial } from 'threefold/authoring';

const toon = surfaceMaterial({
  base: { color: 0xd9b48f, roughness: 0.9 },            // MeshStandardMaterial parameters
  uniforms: { bands: { value: 3 } },
  textures: { paper: texture('textures/paper.png') },
  surface: /* glsl */ `void tf_surface(TFInputs i, inout TFSurface s) {
    s.albedo *= mix(0.85, 1.0, tf_texture(paper, i.worldPos.xz).r);
  }`,
  light: /* glsl */ `vec3 tf_light(TFInputs i, TFSurface s, TFLighting l) {
    float d = floor(l.sunDiffuse * bands) / bands;                // banded sun
    return s.albedo * (d * l.sunColor * l.sunShadow + l.ambient) + l.local;
  }`,
});
```

`surfaceMaterial()` returns a real `THREE.MeshStandardMaterial` with the
hooks in `userData.threefold.shader`.

| Hook | Signature | Runs in | Default |
|---|---|---|---|
| vertex | `vec3 tf_vertex(TFVertex v)` → world-space offset | main and shadow passes, every variant (static, skinned, morph, viewmodel) | none (wind still applies) |
| surface | `void tf_surface(TFInputs i, inout TFSurface s)` | main pass; its `alpha` also in the shadow pass (cutouts) | none |
| light | `vec3 tf_light(TFInputs i, TFSurface s, TFLighting l)` → linear radiance before tone mapping | main pass | ThreeFold's GGX sum |

- `TFInputs`: `worldPos`, `worldNormal`, `viewDir`, `uv0`, `uv1`, `color`,
  `time`, `screenUV`. `TFSurface` (from the base material and its maps):
  `albedo`, `alpha`, `roughness`, `metallic`, `normal`, `emissive`, `ao`.
  `TFLighting`: `sunDir`, `sunColor`, `sunShadow`, `sunDiffuse`, `ambient`
  (hemisphere, probes, light map, environment), `specularEnv`, `local`
  (the point and spot lights' sum); `tf_eachLight` loops the light-grid
  cell for per-light effects.
- Defold: the backend generates `tf_<hash>_<variant>` materials and
  programs from `threefold.vp/fp` with the hooks inserted at marked points,
  only for variants in use (today every batch gets one of seven fixed
  materials, `packages/compiler/backends/defold.mjs:243`).
- Preview: `onBeforeCompile` inserts the same functions into
  MeshStandardMaterial's chunks; the baked-AO patch in
  `packages/preview/browser/app.mjs` (around line 170) moves onto the same
  insertion code.
- Limit: the built-in shader already uses 11 samplers, so a hooked
  material gets 4 textures (checked; the error names the limit). Path A
  has no such limit beyond the target's own.

### Uniforms from scripts

`setUniform(id, name, value)` and `setUniforms(material, { … })` in
`threefold/runtime`: per object (`go.set` on its meshes) or per material
(every mesh using it). Arrays by index or whole. Tours assert
`uniforms: { id: { name: value } }`. Swingverse's nearest-lamps loop becomes
a twenty-line script. Clip tracks on uniforms come later.

### Offscreen passes and post-processing

Shaders that read the scene from earlier passes need those passes declared,
since the JavaScript that rendered them doesn't ship:

```js
export const passes = {
  depths:    target({ from: 'main', attachment: 'depth' }),             // the world pass's depth
  normals:   target({ from: 'main', attachment: 'normal' }),
  reflected: target({ camera: 'mirror', size: 0.5, layers: ['city'] }), // another camera into a texture
};
export const post = [
  pass({ fragment: './shaders/finish.frag', uniforms: { … }, inputs: ['color', 'depths', 'reflected'] }),
];
```

- A material or pass samples a target by name like any texture.
- Defold: the render script is generated from the list: one render target
  per entry, a second colour attachment for `normal`, the extra cameras
  drawn before the main pass, the post chain after it.
- Preview: `WebGLRenderTarget`s and `EffectComposer` `ShaderPass`es built
  from the same list, running the same GLSL.
- `stdlib/postfx` (occlusion, depth of field, bloom, grade) becomes passes
  in this form, so there is one path.

### Escape hatch

`userData.threefold.defold = { vertex: './x.vp', fragment: './x.fp' }` on a
`ShaderMaterial` uses hand-written Defold programs instead of translating.
`compare` on it is reported as the author's responsibility. Also correct
AGENTS.md, which mentions a `userData.threefold.material` substitute that
the compiler doesn't read (`packages/scene/normalize.mjs:114` errors on every
`ShaderMaterial`).

### Verification and exit criteria

- **First check, real-world GLSL:** Swingverse's `wash.vert` and
  `wash.frag` (MIT; vendored with its licence notice under
  `tests/fixtures/third_party/swingverse/`) on a small block of boxes with
  fixed uniform values and its supporting textures. Translated by Path A;
  `compare --max-changed 0.01`.
- Own fixtures: a displacement shader that must shadow correctly, a
  transparent double-sided shader, custom attributes, uniform arrays, a
  skinned `ShaderMaterial`; for Path B a toon light hook, a world-space
  pattern, an alpha-cutout surface hook; an ink post pass reading depth and
  normals.
- `compare` on each, and on `rooftops.js`'s views; changing the GLSL on one
  side only must fail it.
- A tour that changes uniforms from a script and asserts them.
- Translation errors point at the author's file and line.

## R2: a world larger than one load

- **Chunks:** a `chunk` size on the scene (e.g. 64 m). The compiler sorts
  static batches, collision bodies and lights into chunks, and writes each
  chunk as its own collection behind a Defold collection proxy. Zones keep
  working inside a chunk. The light grid becomes per chunk.
- **Streaming:** a standard script (`threefold:streamer`) loads chunks by
  distance from the player with hysteresis and a byte budget, async;
  emits `chunk_loaded` / `chunk_unloaded`. Interactive objects stay in the
  main collection (or move into chunks with saved state; decide in the
  design).
- **Far detail:** per chunk, the compiler makes a simplified merged mesh
  (meshoptimizer's simplifier, build time only) drawn beyond the load
  radius, so the skyline never pops.
- **Compile:** cached per chunk, so editing one district rebuilds one.
- **Exit:** the `cross` tour runs the city's length; asserts the loaded set
  stays within budget and no chunk is missing under the player; frame times
  from replays; collision never missing under the player while walking at
  sprint speed.

## R3: things that move in numbers

### Current compiler coverage

| Feature | Existing path | Remaining work and how to verify it |
| --- | --- | --- |
| Instance colors | [Static batches and shader attributes](authoring.md#instanced-meshes) preserve authored colors. | Use the five-bar fixture as a reference for future render paths. Verify both the rendered colors and the generated buffers. |
| Hardware instancing | The [mesh backend](../packages/compiler/backends/defold.mjs) emits expanded buffers. Defold documents [instancing](https://defold.com/manuals/material/) with local-space models and per-instance attributes. | First prototype a shared model with different transforms and colors on the pinned Bob version. Measure draw calls with the profiler and resource bytes at 1, 100 and 1,000 copies. Check shadows and culling before selecting the path automatically. Keep expansion for incompatible shaders. |
| Changing geometry | [Dynamic buffers](components.md#editing-mesh-and-texture-resources-at-runtime) already support mesh and texture updates. | Compare the cost of updating a buffer against moving instances independently on device. |
| Blended poses | Defold supports [model animation layers](https://defold.com/manuals/model/). The SDK samples clips and drives joints through its own mesh path. | Check whether model import preserves required pivots, materials and bone IDs before using native layers. Compare poses against the Three.js mixer as described in R4. |
| Camera-dependent detail | The scene traversal visits visible children. A Three.js LOD with several visible levels can export overlapping geometry. | Exercise a near and far view and a camera crossing the threshold. Verify one active level per object independently of chunk loading. |

### Proposed runtime work

- **Dynamic instances:** `InstancedMesh` with
  `userData.threefold.instances = 'dynamic'` stays instanced: one mesh
  resource, one draw through Defold's per-instance attributes (local-space
  vertices are already in place since commit 85ed012). Scripts move
  instances with `setInstance(id, index, pos, rot, scale)`, or set them
  all at once from a buffer for whole crowds.
- **Animated crowds:** skinned walkers baked into vertex-animation
  textures at build time (from their clips, through Three.js's mixer), so
  300 people cost one draw and no bones.
- **Stdlib:** `threefold:crowd` (walkers on authored paths with simple
  avoidance of the player) and `threefold:traffic` (cars on lanes), as
  ordinary scripts.
- **Exit:** the `crowd` tour asserts that instances move, stay on their
  paths and part around the player; `compare` on a crowd pose held by
  `animation` steps.

## R4: a procedurally posed character and a rope

- **Blending:** `playAnimation(name, { weight, fade, layer, mask })` with
  cross-fades and additive or masked layers (legs running, arms reaching).
  The runtime already samples clips per bone game object; blending is a
  weighted lerp/slerp per bone before it is written.
- **Bone control:** `setBone(rig, joint, rot, weight)` applied after clips,
  and a stdlib two-bone IK (`threefold/stdlib/ik`) for hands and feet.
- **Rope and other changing geometry:** a `ribbon()` / `rope()` builder
  whose shape comes from up to 32 control points set by a script
  (`setPoints(id, points)`), placed in the vertex shader from a constant
  array, so nothing is uploaded per frame. Lit with the scene's material,
  hooks included.
- **Exit:** a `poses` tour asserts blended joint positions against Three.js's
  own mixer at the same weights and times; the rope's end stays on the hand
  and the anchor within 1 cm during the `swing` tour.

## R5: a third-person player

- `stdlib/player_third.ts`: capsule motor (sharing code with `player.ts`),
  camera-relative movement, and a follow camera that orbits on the mouse or
  right stick and pulls in when a wall is between it and the player
  (through `rayHits`).
- The swing itself stays game code in the benchmark scene's scripts (anchor
  search with `rayHits`, pendulum constraint, release), because it is the
  game, not the toolkit. It is the proof that the toolkit is enough.
- **Exit:** the `swing`, `corner` and `fall` tours pass natively; `replay`
  of a recorded run reproduces the same landing.
- Small and independent of R2-R4; can run alongside R1.

## Open questions

- What Defold supports per target (HTML5 WebGL 2, Metal, and later
  Vulkan): uniform arrays in material constants, unsigned-integer and
  array textures, integer vertex attributes, multiple colour attachments.
  Swingverse uses all of them. Prove with a spike before writing the
  translator; unsupported ones become per-target compile errors.
- Does Defold's instancing cover everything R3 needs on HTML5 (WebGL 2) as
  well as Metal? Prove with a spike before designing the API.
- Interactive objects inside streamed chunks: keep them all resident, or
  stream them with their saved state?
- Lua performance for a large motion script on HTML5. Measure with the
  R5 swing script before anything depends on it.
- Whether `tf_eachLight` is enough for stylized lighting or authors will
  need the raw light list.
