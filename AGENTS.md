# ThreeFold: instructions for coding agents

Author worlds in Three.js and gameplay in TypeScript. ThreeFold compiles
the world to Defold resources and gameplay scripts to Lua. Defold runs the
game. Three.js, Node and TypeScript are development tools.

This file documents only what is implemented. If something is listed under
"Not implemented yet", do not call it and do not invent an API for it.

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

Choose the shipping platform first. From the game root, run
`threefold build --target native` for the host desktop or
`threefold build --target html5` for the browser.

For iPhone or iPad, use `threefold build --project-only` and run
Bob on `.build/project` with `arm64_sim-ios` for Simulator or `arm64-ios` for a
device. Follow the [iOS instructions](skills/threefold/SKILL.md#native-ios)
to check the Defold executable and archives and launch the app on the requested
target. A web tour proves browser behavior only. Report native blockers and get
explicit approval before substituting a WebView.

Declare the scene and title in `threefold.config.ts` at the game root.
Use scene scripts by default.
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

## Install for game development

For a standalone installation use [the agent prompt](https://threefold.build/install.txt) or run `npm install -g https://threefold.build/downloads/threefold.tgz`, `threefold setup` and `threefold doctor`. Use `threefold init my-game` and then `cd my-game && npm install`. The project pins the versioned SDK archive.

## Setup (a fresh clone)

Run these once, in the repository root, then make sure `doctor` passes
before doing anything else:

```bash
npm install                              # three, playwright-core, TypeScript-to-Lua, Defold types
npx playwright-core install chromium     # headless browser for HTML5 captures and tours
tools/fetch-bob.sh                       # Defold's builder (bob.jar, pinned version, SHA-256 checked)
bin/threefold doctor                     # every check must say [ok]
bin/threefold test                       # the test suite: the checkout works
```

Requirements: **Node.js 23.6 or later** (sources are run directly, TypeScript
included) and **Java 25 or later** (bob.jar for the pinned Defold version is
built for it). You can set `JAVA=/path/to/java` to select a JDK. Otherwise
the CLI looks for ThreeFold Editor’s Game Tools on Apple silicon, an existing
Mac installation of Defold, then Java on `PATH`. A separate Defold editor is
optional. `doctor` exits 4 and prints the fix for each
missing piece. Desktop verification (`--target native`) builds for the
host's platform only; it is exercised on macOS (Apple Silicon).

Nothing that the tools write is committed: `generated/`, `artifacts/`,
`preview/` build output, `.threefold/` (checkpoints, `NEXT.md`) and `.cache/`
are all reproducible and git-ignored.

Start with the Bellwether depot quickstart. The [starter guide](docs/starters.md) maps all five games to their source files, generators and tours. Run `npm run arcade` to build a local menu of release games. Check those files with `npm run arcade:check` (browser controls and save continuity) and `npm run arcade:tours` (all starter tours). The original room remains a regression fixture.

```bash
bin/threefold render starter.bellwether --views desk,bench
bin/threefold tour starter.bellwether --tour all
bin/threefold list quickstarts
```

## The loop

```bash
bin/threefold doctor                                  # once: check the toolchain
bin/threefold list assets                             # asset constructors (assets/)
bin/threefold describe furniture.cabinet              # parameters, defaults, limits
bin/threefold validate scenes/room.js                 # normalize + compile, report problems
bin/threefold render furniture.cabinet --set drawers=4 --views all
bin/threefold render scenes/room.js --target defold --views entrance,cabinet
bin/threefold tour scenes/room.js --tour all          # walk, open, collect, assert (native)
bin/threefold compare scenes/room.js                  # browser vs Defold report
bin/threefold compare scenes/room.js --behavior       # graybox vs final art: same behaviour?
bin/threefold verify-build scenes/room.js             # clean copy, offline launch, tours + replays
bin/threefold evidence scenes/room.js                 # the unified evidence report
bin/threefold checkpoint save scenes/room.js          # keep the verified playable build
```

**Starting work on an existing project?** If `.threefold/NEXT.md` exists
(`checkpoint save` writes it), read it first and run
`bin/threefold checkpoint verify` before changing anything.
`docs/diagnostics/` has a recipe per symptom.

Then **open the PNGs and look at them** (with your image tool) before calling
anything done. A successful build is not visual success, and screenshots are
not gameplay: interactive objects are proven by a tour that drives the player
through the native game (see Tours).

Use `--json` with commands such as `validate`, `inspect`, and `tour`. Help and preview messages are text. Exit codes: `0` ok, `1` invalid or failed,
`2` usage error, `3` build or capture failed, `4` environment problem (run
`bin/threefold doctor`).

## Commands

| Command | What it does |
|---|---|
| `play <scene> [--host h] [--port n]` | Build and serve the Defold game locally. |
| `clean [--dry-run]` | Preview or clear compiler caches and Bob intermediates. Keeps checkpoints, exports, bundles and evidence. |
| `init [dir] [--quickstart id] [--set key=value] [--force]` | Defaults to Bellwether. Use `list quickstarts` for choices.  Scaffolds a standalone ThreeFold game project (`package.json`, starter scene, TypeScript script, `AGENTS.md`, `CLAUDE.md`, and `.agents/skills/threefold/SKILL.md`). |
| `skill [show\|install [dir]]` | Prints or installs the portable ThreeFold Agent Skill (`--claude` for `~/.claude/skills/threefold`, `--project` for `.agents/skills/threefold`, default `~/.agents/skills/threefold`). |
| `--version` | Prints the installed SDK version. |
| `update [--check] [--project\|--global]` | Compares or updates the packaged CLI and SDK. A game keeps its own version and lockfile. Linked checkouts and the editor’s private install are managed separately. |
| `setup [--no-browser]` | Reuses Game Tools or downloads the pinned builder. Installs Chromium unless skipped. |
| `doctor` | Checks Java 25+, Bob, Node, compiler dependencies, headless Chromium and the preview project. |
| `list quickstarts`, `list generators` | Installed games and parameterized authoring tools. Use `--json` for controls and IDs. |
| `studio [name or source] [--port n]` | Local parameter editor, variations, JSON recipes, PNG and GLB export. See [Studio](docs/generators.md). Use `studio interior` for seeded buildings and `roomPlan` with `furnishings` from `threefold/generators/interior` for existing rooms. Reserve space for quest objects and paths. |
| `list assets` | Registered asset constructors (`assets/**`, plus folders in `THREEFOLD_ASSETS`). |
| `describe <asset-id>` | Parameter schema: type, default, min, max, allowed values, description. |
| `schema metadata` | The `userData.threefold` metadata schema, as JSON. |
| `validate <source>` | Normalizes and compiles; errors (unsupported materials, bad metadata) exit 1. |
| `inspect <source>` | Compiled triangles, batches, estimated draw calls, motion groups, collision bodies, interactive objects, views, tours. |
| `normalize <file.glb\|file.gltf>` | Validates a glTF model (units, handedness, origin, pivot, bounds, normals, back faces, material slots, texture dependencies, complexity, hierarchy, anchors, collision fit) and writes a normalised copy (`--width`, `--pivot`); the original is never touched. |
| `compile <source> [--force]` | Writes the IR to `generated/<id>/` and the Defold resources into `preview/`. Cached on the source's import graph, parameters and compiler files. |
| `build [--target native\|html5] [--variant release\|debug] [--entry game\|debug] [--output dir]` | Build the game in `threefold.config.ts`. A debug build uses configured test entries by default. Use `--entry game` to debug the playable game. |
| `build --project-only --variant debug --entry game` | Export `.build/project/game.project` and gameplay line mappings for a debugger. Skips Bob and leaves bundles untouched. |
| `build <source>` | Compile, then bundle the Defold project for HTML5 with bob. |
| `render <source> [--target defold\|browser] [--views a,b\|all\|orbit] [--output dir\|file.png] [--no-build]` | Screenshots: `artifacts/<id>/<target>/<view>.png`. Default target `defold`. |
| `tour <source> [--tour name\|all] [--target defold\|native\|browser] [--native-input actions] [--viewport WxH]` | Runs scripted walkthroughs (see Tours), each in a fresh game; writes screenshots and `tour.json`; exit 1 if a step fails. `defold` = the HTML5 build in headless Chromium; `native` = the desktop bundle for this machine (see Native builds). |
| `compare <source> [--views a,b \| --tour name] [--max m --max-changed c]` | Renders both targets and writes `artifacts/<id>/comparison.html` (slider, difference image, stats, diagnostics). With `--tour`, writes the report under `artifacts/<id>/compare-<tour>/`, runs that tour on both targets and compares its same-named screenshots (poses held by `animation` steps). `--max` (mean difference) and `--max-changed` (share of pixels off by more than 10%), fractions 0–1, make either form a check (exit 1). |
| `preview <source> [--port n]` | Live browser preview (reload after editing the source). |
| `compare <source> --behavior` | Runs every tour with graybox and with final visuals and diffs outcome, inventory, object states, positions and the event sequence; `artifacts/<id>/behavior.json`. |
| `record <scene> [--drive tour] [--viewport WxH] [--fixed 60] [--host h --port n]` | Records a person playing (open the printed URL, F9 saves) or a real-input-only tour, frame-locked; `recordings/<scene>-….json` (versioned format). |
| `replay <recording> [--repeat n]` | Replays the input through the game's own listeners at the same frames; compares final state and the game's trace, names the first diverging frame; reports frame times. |
| `verify-build <scene> [--tour …] [--recording file\|none] [--native none\|--native-input actions] [--keep]` | Copies the bundle outside the workspace, checks SHA-256, scans for workspace paths, serves it statically with the network blocked, runs all tours and recordings; then checks the native desktop bundle (copy, SHA-256, leak scan, tours with unrestricted network access); `verify-build.json` with what was not verified. |
| `evidence <scene> [--reviewed "note"]` | The unified evidence report (`artifacts/<id>/evidence.json`): structural, resources, visual, behaviour per tour class, art substitution, replays, frame times, clean launch, known defects (`.threefold/defects.json`), unverified. Inspect missing and stale results separately. The exit status checks structure, behavior including art substitution, and clean launch. |
| `checkpoint save <scene> [--next … --accept …] \| verify [latest\|previous] \| compare \| restore [name] [--to dir]` | Keeps the last two verified builds with the exact source (revision, patch, untracked files), recordings, tours, evidence and screenshots in `.threefold/checkpoints/`; writes `.threefold/NEXT.md`. Restore never touches the working tree. |
| `verify-resources [source]`, `verify-geometry <source>` | SHA-256 manifests of compiled and bundled files, lossless batching, instance transforms and colors, and `.buffer` and `.glb` round trips. |
| `test` | The test suite (`tests/*.test.mjs`): compiler, scripts, playtests, probes, glTF input. |

`<source>` is a scene or asset file (`.js`, `.mjs`, `.ts`) or a registered
asset id. Parameters: `--set key=value`, typed and range-checked from the
source's `params` schema.

Views: `three_quarter`, `front`, `back`, `left`, `right`, `top`, `orbit_0` …
`orbit_7` (framed on the bounds automatically), the shortcuts `all` and
`orbit`, plus any named views the source exports.

## Conventions

- **Units are meters.** Right-handed, **+Y up**, an object's **front faces +Z**,
  and an asset's **origin is on the floor at the centre of its footprint**.
- Builder rotations are in **degrees** (`at(pos, 90)` turns about Y); plain
  Three.js objects use radians as usual.
- Colors are sRGB (Three.js `Color` handles the conversion; the renderers light
  in linear space with ACES tone mapping).
- Randomness: always through `rng(seed)`; the same source, parameters and seed
  give identical output (tested).
- Give every gameplay-relevant object a stable `id` (letters, digits, `_`).
- Share materials: create each `MeshStandardMaterial` once and reuse it, not
  one per object (meshes batch per material).
- Bevel manufactured edges (`box(..., { bevel: 0.004 })`).
- Don't hand-edit anything in `generated/`, `preview/main/render/` or
  `preview/main/generated/`; it is rewritten on every compile.

## Writing a source

A source module default-exports a function `(params) => THREE.Object3D` (or an
Object3D), and may export `id`, `description`, `params` (schema), `views`,
`player`, `lighting`, `tours`, `stage`, `bindings`, `display` and `saveKey`. Ordinary Three.js works; the helpers
in `threefold/authoring` are optional.

```js
import * as THREE from 'three';
import { builder, meta, rng } from 'threefold/authoring';

export const id = 'crate';
export const params = { seed: { type: 'integer', default: 3, description: 'Variation seed.' } };
export const views = { overhead: { eye: [0.5, 0.9, 0.6], target: [0, 0.3, 0], fov: 35 } };

export default function crate({ seed = 3 } = {}) {
  const r = rng(seed);
  const b = builder();
  const pine = new THREE.MeshStandardMaterial({ color: 0xc29a6b, roughness: 0.75 });
  b.group('crate', { id: 'crate', collision: { type: 'bounds' } }, () => {
    b.box(pine, [0, 0.2, 0], 0.6, 0.4, 0.4, { bevel: 0.01 });
  });
  b.moving('lid', [0, 0.4, -0.2], { interaction: { type: 'hinge', axis: [1, 0, 0], angle: -100, pivot: [0, 0, 0] } }, () => {
    b.box(pine, [0, 0.015, 0.2], 0.62, 0.03, 0.42, { bevel: 0.006 });
  });
  return b.root;
}
```

An asset (no directional, ambient or hemisphere light of its own; a lamp's
bulb or a flashlight's beam doesn't count) is rendered on a neutral ground
under a default sun and sky, framed on the asset; `export const stage = false`
turns that off. A scene brings its own floor, lights and `player`.

### Builder helpers (`builder()`)

All positions are in the current local frame; `at` and `group` nest frames.

| Helper | Makes |
|---|---|
| `at(pos, rotY \| [x,y,z], fn)` | A local frame (degrees). |
| `group(name, meta?, fn)` | A named group, optionally with metadata. |
| `zone(id, meta?, fn)` | A spatial zone (batching splits on it; acoustics metadata). |
| `moving(id, pos, meta?, fn)` | An independently moving part (its own Defold game object); origin = pivot. |
| `box(mat, pos, w, h, d, { bevel, solid, rotation, name, shadow })` | Box (rounded when `bevel`); `solid` adds box collision. |
| `panel(mat, pos, w, h)` | A plane facing +Z. |
| `rod(mat, a, b, r, { r2, segments })` | Cylinder between two points. |
| `wire(mat, points, r)` | Tube along a smooth curve (cables, bent pipes). |
| `loop`, `oval`, `extrude(mat, pos, outline, depth)` | Torus, ellipsoid, extruded 2D outline. |
| `wall(mat, [x,z], [x,z], height, thickness, { openings: [{ at, width, bottom, height }] })` | A wall with door/window openings, with collision. |
| `floor(mat, [x0, z0, x1, z1], y, thickness)` | A slab with collision. |
| `solid(size, pos)` | Collision only. |
| `light(pos, color, intensity, range, { id, group, dynamic })` | Point light (candela, like Three.js). |
| `add(obj)` | Any Three.js object, into the current frame. |

Also: `meta(obj, data)` (merges into
`userData.threefold`), `rng(seed)` (`float`, `range`, `int`, `pick`, `chance`, `child`).

### Metadata (`userData.threefold`)

Run `bin/threefold schema metadata` for the full schema with descriptions.
The main fields:

- `id`, `zone`, `persistent`, `shadow` (false = casts no sun shadow; every
  mesh casts by default, whatever Three.js `castShadow` says).
- Add `spawnable: { capacity: 24 }` and an explicit id to a rigid mesh or
  group for [runtime copies](docs/spawning.md). Scene scripts call
  `spawnObject`, `cloneObject`, `reparentObject` and `destroyObject`.
- Large static sets of matching meshes share geometry automatically.
  Set `autoInstance: false` to keep a subtree merged, or `true` to also
  consider small sets. Use `instances: 'pool'` on a named `InstancedMesh`
  for `acquireInstance`, `updateInstance` and `releaseInstance`.
- On an `InstancedMesh`, `instances: 'auto'` selects shared Models when compatible.
  Use `'expanded'` to bake the geometry, or `'dynamic'` with an explicit `id` to
  require [editable copies](docs/instancing.md). Check `inspect --json` for the
  representation and any fallback reason.
- `script: './scripts/x.ts' | 'threefold:<name>'` and `props: {...}`: the
  gameplay script the object runs (see Gameplay scripts).
- `motion: 'independent'` makes its own game object. Anything with a
  `script`, `interaction`, `collectible`, `container` or `inspectable` is
  independent automatically, and moves with everything under it.
- `collision`: `{ type: 'box'|'sphere'|'capsule', size|radius|height, position, rotation }`,
  `{ type: 'compound', shapes: [...] }` or `{ type: 'bounds' }` (a box around the
  object's own geometry, excluding independent children). `trigger: true`
  makes a trigger.
- Shorthands for standard scripts (still supported; each becomes the script
  in brackets with these fields as its props): `interaction`:
  `{ type: 'slider', axis, distance, duration }` (`threefold:slider`),
  `{ type: 'hinge', axis, angle, pivot, duration }` (`threefold:hinge`),
  `switch` (`threefold:switch`), any other type (`threefold:button`);
  `collectible: { item }` (`threefold:collectible`), `inspectable: { title, text }`
  (`threefold:inspectable`); `lock` goes to the script as `props.lock`.
  `container: { capacity }` marks the parent of items with `reachInside`. They cannot be picked while the container is moving or its `state.open` is `false`. Enforce capacity in the game script.
- `uv` (on a material or mesh, for textures authored in meters): `box`
  (meters, U along each piece's long side, so grain follows boards), `world`
  (world space, V up, courses level and continuous across pieces: brick,
  tile, plaster), `keep` (the default: the geometry's own UVs).

### Three.js support

Meshes, groups, BufferGeometry (indexed or not, interleaved), InstancedMesh
(shared Models or expansion), MeshStandard/Physical (subset; warnings for clearcoat,
transmission, sheen), Basic/Lambert/Phong/Toon (approximated, warned),
vertex colors, material groups, Directional/Ambient/Hemisphere/Point/Spot
lights, cameras (become views), ShaderMaterial and RawShaderMaterial
(translated, below). **Points, Lines and Sprites**
are drawn as Three.js draws them, unlit, with a shader of their own
(`main/shaders/threefold_unlit.*`):
- `Points` + `PointsMaterial`: camera-facing squares, `size` with
  `sizeAttenuation` (as Three.js: size / depth of screen height) or in pixels
  without it; `color`, `vertexColors`, `map` (+ `alphaTest` for round dots),
  `opacity`/`transparent`.
- `Line`, `LineLoop`, `LineSegments` + `LineBasicMaterial`: 1-pixel lines,
  as in WebGL (`linewidth` is ignored there too; `LineDashedMaterial` is
  drawn solid). Index buffers and `drawRange` are honoured.
- `Sprite` + `SpriteMaterial`: camera-facing, sized by the sprite's scale,
  `center`, `rotation`, `sizeAttenuation: false` (constant screen size),
  `map`, `color`, `opacity`.
They batch per motion group and material, move with their game object
(clips, scripts), and cast no shadows and have no collision. Pixel sizes
are framebuffer pixels (Three.js multiplies by the device pixel ratio).
The reference: `scenes/prims.js` (`compare` and `compare --tour arm`).
`convertThin(root)` from `threefold/authoring` is the explicit alternative:
static lit geometry (quads facing +Z, ribbons or tubes for lines) that can
take collision and shadows.
**ShaderMaterial / RawShaderMaterial** are translated as written
(`packages/compiler/glsl.mjs`): the author's GLSL (ES 1.00 or 3.00) runs in
Defold, and the browser preview runs it unchanged, so `compare` checks it.
- Three.js's built-ins map onto Defold: `modelMatrix`, `viewMatrix`,
  `projectionMatrix`, `modelViewMatrix`, `normalMatrix`, `cameraPosition`,
  `isOrthographic`; attributes `position`, `normal`, `uv`, `uv1`, `color`
  (raw, as Three.js passes it), and any custom attribute by name.
- Uniforms (float, int, bool, vectors, `Color`, mat2-4, arrays of them) start
  at their `material.uniforms` values; samplers take a 2D texture (PNG,
  DataTexture, CanvasTexture), with its wrap and filter, or a
  `sampler2DArray` a `DataArrayTexture` (its layers stacked in one 2D
  texture; `texture()` and `textureLod()`); an sRGB-tagged texture is
  decoded in the shader as Three.js decodes it.
- Preprocessing as Three.js compiles it: `defines`, plus the macros its
  program prefix adds (`USE_COLOR` with `vertexColors`, `DOUBLE_SIDED` /
  `FLIP_SIDED`, `USE_SKINNING`, `USE_INSTANCING`, `USE_INSTANCING_COLOR`);
  `#if` blocks are resolved before translation, so declarations in a
  dropped branch (an optional sampler) don't exist.
- Instancing: an `InstancedMesh` (or `InstancedBufferGeometry`) under a
  ShaderMaterial is expanded into one mesh that keeps its own space, with
  what Three.js gives the shader per instance as vertex streams:
  `instanceMatrix`, `instanceColor`, every `InstancedBufferAttribute`
  (`meshPerAttribute` honoured), `gl_InstanceID`. `gl_VertexID` is the
  vertex's index in its own geometry, whatever the batching (shaders that
  place vertices from a texture work).
- Render state: `transparent`, `side`, `blending` (none, normal, additive);
  depth testing is `LessEqual`, as Three.js's default (a sky drawn at the far
  plane with `gl_Position = p.xyww` shows).
  Shadows as in Three.js: a mesh casts from its positions (not its vertex
  shader), unless it has a `customDepthMaterial` ShaderMaterial, which is
  translated and drawn in the shadow passes instead (displacement included).
  They receive no ThreeFold lighting: the shader lights itself.
- A mesh with a translated material is its own game object, so `position`
  and `normal` reach the shader in the mesh's own space, as in Three.js
  (no batching). `material.userData.threefold = { space: 'world' }` merges
  its meshes per group when the shader doesn't depend on object space
  (e.g. it only uses `modelMatrix * position`).
- Nothing in JavaScript runs in the game: set uniforms that change from a
  script, `setUniform(self | id | materialId, name, value, index?)`. Tours
  assert them, `uniforms: { objectOrMaterialId: { name: value } }` (Three.js
  form: a number, or a list for vectors; numbers within 0.001); `reset`
  restores the authored values.
- The author's code is not rewritten: built-ins and uniforms become `#define`
  aliases or globals filled at the top of `main()`, so a local or parameter
  named like a uniform shadows it as in Three.js.
- Three.js chunks that are plain GLSL are included: `common`, `packing`,
  `begin_vertex`, `beginnormal_vertex`, `defaultnormal_vertex`,
  `project_vertex`, and the skinning chunks (`skinning_pars_vertex`,
  `skinbase_vertex`, `skinnormal_vertex`, `skinning_vertex`). On a
  SkinnedMesh the material compiles with `USE_SKINNING` and the chunks read
  ThreeFold's bone matrices (the same runtime as skinned standard meshes);
  elsewhere they are empty, as in Three.js. A skinned mesh with no
  `customDepthMaterial` casts through a translated skinned depth material.
  Reference: `scenes/skinning.js --set material=shader`
  (`compare --tour pose`: 0.13% of pixels changed; 5.4% without the bones).
- A production shader as written: `scenes/silk_ink.js` draws Swingverse's
  skinned figure shader (MIT, copied verbatim in `scenes/vendor/swingverse/`)
  on a figure built in the scene, its `time` driven by a script
  (`compare --set live=false --tour pose`: under 1.5% of pixels changed).
- A production world as written: `scenes/swingverse_city.js` draws
  Swingverse's Manhattan, built by its own code (`node tools/swingverse/bake.mjs
  <checkout>` runs his island builders and workers in Node and writes the
  view to `.cache/swingverse/city/`): 765k triangles, 28 of his
  ShaderMaterials, drawn through his whole frame as declared passes (his
  three sun shadow maps, the rivers' mirror, the HDR world, a six-level
  blur pyramid, the scatter pass and `finish.frag`). `compare --views shot`:
  1.2% mean, 1.8% of pixels changed.
- `sampler2DShadow` is a depth texture compared as the GPU does with
  `LessEqualCompare` and linear filtering (four depths, weighted
  bilinearly; `texture()` and `textureSize()`). Several fragment outputs
  (`layout(location = n) out`) draw to a target's attachments in order.
  A `null` sampler reads (0, 0, 0, 1), as Three.js's empty texture.
- Errors (with the line): other Three.js chunks (lights, fog, maps),
  `lights: true`, struct uniforms.
- The reference: `scenes/shaders.js` (`compare --max-changed 0.005`: without
  the depth material's shadow it reaches 0.009; `tour --tour recolor`);
  `tests/shaders.test.mjs`.

**Declared passes** (`export const passes`, or `passes` beside `root` in
what the default function returns): what Three.js code does with
`renderer.setRenderTarget()` and `renderer.render()` each frame, as a list
the game runs in order (and the browser preview runs with WebGLRenderer):

```js
export const passes = [
  { name: 'sun', scene: casters, camera: sunCamera, target: shadowMap, once: true },  // a shadow map, drawn once
  { name: 'world', scene: 'main', target: hdr, clear: { color: [0, 0, 0, 1] } },     // the scene, from the view's camera
  { name: 'finish', material: finishMaterial, target: null, clear: { depth: false } }, // a full-screen quad to the screen
];
```

- `target`: a `WebGLRenderTarget` (`null`: the screen; the last pass must
  draw there). Its textures (`texture`, `textures[k]` with `count`, and a
  `depthTexture`) are sampled by any ShaderMaterial uniform, as in Three.js.
  Sizes are fixed, or the window's times a share:
  `rt.userData = { threefold: { size: { share: 0.5, round: 'floor' } } }`
  (what a resize handler would set). `HalfFloatType`/`FloatType` are RGBA16F/32F.
- `scene`: `'main'` (the world, from the view's camera) or an Object3D
  drawn only by this pass, with `camera` (`'main'` or any camera; its
  matrices are taken at compile time). `material`: a ShaderMaterial drawn on
  a full-screen 2x2 plane. `clear: { color: [r, g, b, a] | null, depth }`.
  `once: true` draws on the first frame only (static shadow maps).
- `MeshDepthMaterial` (depth only, `polygonOffset`, `alphaTest` with a
  `map`) is translated for depth passes.
- `WebGLRenderTarget.samples` requests MSAA through Defold's `sample_count`.
  The adapter chooses a supported value. With a shader-readable `depthTexture`,
  a cleared main pass writing a single color attachment exclusively at four
  samples uses four world draws and a color resolve. Later passes read the
  first sample's depth. Other multisampled depth textures fall back to one
  sample with a warning.
- Camera-dependent uniform values keep their compile-time values.
  `colorWrite` is unsupported.
- The reference: `scenes/passes.js` (a shadow map, an HDR target, a finish
  pass; `compare --views shot`: 0.0%).

**Morph targets** (`morphAttributes.position`/`normal`, relative or absolute,
`morphTargetInfluences`, `morphTargetDictionary`) are blended on the GPU as
Three.js does: the deltas go into a texture the vertex shader reads, up to 64
targets per mesh, on skinned meshes too (morph before skinning). Weights
start as authored; clips animate them (`morphTargetInfluences` tracks) and
scripts set them: `setMorph(mesh, target, weight)` (target = name or index),
`getMorph`; tours assert `morphs: { mesh: { name: weight } }`. Morph meshes are
drawn opaque. The reference: `scenes/morph.js` (`compare --tour poses`).
Skipped: invisible objects.

**glTF/GLB files** load with Three.js's own GLTFLoader, in the compiler
and the browser preview alike; the result is ordinary Three.js content
(hierarchy, PBR materials, KHR extensions GLTFLoader supports, clips):

```js
import { loadGLTF } from 'threefold/authoring';
export default async function scene() {
  const gltf = await loadGLTF(new URL('./models/crate.glb', import.meta.url));
  gltf.scene.getObjectByName('lid').userData.threefold = { id: 'lid' };  // metadata as usual
  root.add(gltf.scene); root.animations = gltf.animations;
  ...
```

Images: PNG and JPEG (embedded, data URI or external files); WebP/KTX2
images and Draco/meshopt compression are errors (no decoder in Node). The
files a source reads (`loadGLTF`, `texture()`) are part of the compile
cache key. The reference: `scenes/gltf.js` (`.glb` and `.gltf` written by
`scenes/models/make_gltf.mjs`).

**Animation clips** (`THREE.AnimationClip`) are translated: put them on
`root.animations` (the Three.js convention; what GLTFLoader gives you) or
export `animations`. Each clip is evaluated by Three.js's own
`AnimationMixer` at build time, at least 30 samples per second including
both endpoints (linear, discrete and smooth
tracks, quaternion slerp, all as Three.js plays them) and played natively
(linear/slerp between samples). Animated objects become their own game
objects automatically; nesting works (a rotor inside a turning head).
Position, quaternion, scale and morph-weight tracks; other tracks (material
properties, visibility) are warned and skipped.
- Start clips at launch: `export const autoplay = ['spin', { clip: 'bob', loop: false, speed: 2 }]`
  (or `userData.threefold.autoplay` on the root); autoplay loops by default.
- From scripts: `playAnimation(name, { loop, speed, from })`, `stopAnimation`,
  `seekAnimation(name, t, keepPlaying)`, `animationTime`; a clip played once
  emits `animation_finished` `{ clip }`. A negative `speed` plays it
  backwards from its end (`animation_finished` then carries `reversed: true`).
  Clip events (`clip.userData.threefold.events`, set by `rig.bake`) emit
  `animation_event` `{ clip, event, time }`. Enabled scene scripts can
  [handle these events](docs/scripting.md#animation-events) in `onAnimation`
  before `update`. Filter by `event.clip` and `event.type`. Seeking and
  stopping emit neither event.
- In tours: `{ animation: { clip, time } }` holds a clip at an exact time
  (both targets), `{ animation: { clip, loop } }` plays it, `{ animation: { clip, stop: true } }`;
  assert `animations: { clip: { playing, loop } }`. Number arrays in asserts
  (positions) match within 1 mm.
- The reference: `scenes/animation.js`, whose tours compare native world
  positions with Three.js's at the same times.

**Rigs** (`rig()` from `threefold/authoring`): a hierarchy of
named joints with stable ids (`rig.joint('body')` → id `<rig>_body`), plus
`rig.bake(name, duration, update, { rate, loop, events, tolerance })`, which
samples an update function offline into an AnimationClip — the same
sampled-track path as imported clips, played natively. Every clip starts
from the rest pose (the pose authored before any bake). Only channels that
leave the rest pose become tracks, so a joint no clip moves stays static and
batches with its parent; joints are ordinary groups (merge only within a
joint; animated joints become motion groups). Validated: non-finite
transforms and bad events throw; a looping clip (the default) whose last
pose doesn't meet its first is a compile warning (`loop: false` for
one-shot clips). `events: [{ time, name }]` are emitted by the runtime as
`animation_event` `{ clip, event, time }` when playback crosses them, in
either direction. Reactive gameplay stays in scripts; the update function
runs at build time only. The reference: `assets/machines/drone.js` (four
folding arms with independent rotors, a yaw/pitch gimbal carrying a camera
and a searchlight; idle, sweep, deploy and retract clips) in
`scenes/drone.js`, whose tours assert joint and marker positions against
Three.js's mixer, the events in order, reversal and reset;
`compare --tour poses` checks the gimbal's beam on the floor.

**First-person viewmodels** (what Three.js expresses as an object parented
to the camera): a top-level group with `userData.threefold.viewmodel =
{ fov, near }`, built in camera space (−Z forward, +Y up, +X right). Every
frame it is placed at the player's eye (at the camera of a view or `camera`
step with `viewmodel: true`, which also shows it there), and drawn after the
world with the depth cleared and its own field of view and near plane, so it
never cuts into a wall; its meshes cast no sun shadow. Lights inside it (a
flashlight beam at the lens) light the world from where they are, through
the moving-light path; `player: { flashlight: { light: '<id>', on } }` makes
F (and the tour `flashlight` step) switch that light instead of the built-in
one. Skinned, morph and transparent meshes in a viewmodel are drawn with the
world (warned). The browser preview draws it the same way, so `compare`
checks it. The reference: `assets/equipment/flashlight.js` (raise, lower,
inspect, click clips; the beam at the emitter anchor) held in
`scenes/flashlight.js` (`compare --views held,wall,room --max-changed 0.005`;
tours assert the model and the beam where Three.js puts a child of the
camera, the clips' events, the switch, and carrying it).

**Sound** (`sound()` from `threefold/authoring`): `THREE.Audio` and
`THREE.PositionalAudio` need WebAudio, which Node (where the compiler runs)
lacks; `sound()` is their counterpart with the same parameters, an Object3D
you place like any other:

```js
const hum = sound(new URL('./sounds/hum.wav', import.meta.url),
  { id: 'hum', loop: true, autoplay: true, volume: 0.9, refDistance: 1.5 });   // rolloffFactor, maxDistance, distanceModel, positional
hum.position.set(0, 0.6, 0.25); root.add(hum);
```

In the game each is a Defold sound component; positional ones are
attenuated with PositionalAudio's distance model (inverse, linear,
exponential) and panned from the camera every frame. Formats: `.wav` (16-bit
PCM) and `.ogg` (Vorbis). Use `playSound(id, { volume, speed })`, `setSoundVolume(id, gain)`,
`pauseSound(id)` to pause, `pauseSound(id, false)` to resume and `stopSound(id)`.
Events include `sound_started`, `sound_finished`, `sound_stopped`, `sound_paused` and `sound_resumed`
(`{ sound }`). Tours assert `sounds: { id: { playing } }` and what the mixer
actually produced, `audio: { level|left|right: [min, max] }` (RMS over the
last 0.1 s; works headless and natively). The browser preview plays them as
real PositionalAudio (after a click). The reference: `scenes/audio.js`
(distance, pan, a script-played chime, reset).

**Skinned meshes** (`THREE.SkinnedMesh` with a `Skeleton`, from code or
GLTFLoader) are skinned on the GPU in the native game: every bone becomes a
game object (clips drive them like any animated object), and each frame the
runtime sends the bone matrices to a skinned shader (up to 64 bones and 4
weights per vertex, as Three.js). Skinned meshes are drawn without frustum
culling, opaque only. Verify the surface, not just the bones:
`bin/threefold compare scenes/skinning.js --tour pose --max-changed 0.005`
runs the tour on both targets and fails if the screenshots differ (breaking
the weights in the shader moves `changed` from 0.15% to over 0.8%).

Textures authored on Three.js materials are exported (`map`, `normalMap`,
`roughnessMap`, `metalnessMap`, `aoMap`, `emissiveMap`, `alphaMap`) from PNG
and JPEG files, DataTextures (RGBA/RG/Red, 8-bit or float) and CanvasTextures.
For a CanvasTexture make the canvas with `canvas(width, height)` from
`threefold/authoring` (a real canvas in Node too; text with generic fonts
differs slightly between the two sides, so draw shapes or register a font).
`alphaMap` (green channel) and the map's own alpha are packed into the
albedo alpha; `transparent: true` with alpha in the map blends, and
`alphaTest` cuts out, shadows included. Load files with `texture('textures/x.png',
{ repeat, offset, rotation })` from `threefold/authoring`: it works in Node
and the browser preview. Albedo is written as sRGB (linear data converted),
normals raw, and roughness, metalness and AO packed into one ORM map with the
material's factors baked in. Texture transforms are baked into UVs.
Standard materials keep minification, mip level and magnification filters
per exported map. For crisp sprites, use `THREE.NearestFilter` for both
minification and magnification. The compiler warns about clearcoat maps
and non-repeating wrap modes. The native material repeats at tile edges.
See `scenes/maps.js` and `starters/showcase_sidescroller.js`.

The other maps are translated as Three.js uses them (reference:
`scenes/surface_maps.js`, `compare`):
- `displacementMap` (`displacementScale`, `displacementBias`): the vertices
  move along their normals at build time; normals are kept, as in Three.js.
- `bumpMap` (`bumpScale`): per pixel in the shader, with Three.js's own
  formula (the tilt is bumpScale x the height's change per screen pixel, so
  it can't be baked into a normal map). A `normalMap` wins, as in Three.js.
- `lightMap` (`lightMapIntensity`, `channel` 0 or 1 = `uv` or `uv1`): baked
  irradiance added as indirect diffuse.
- `envMap` or `scene.environment` (equirectangular, any range: float
  DataTextures stay HDR; or a CubeTexture), `envMapIntensity`,
  `environmentIntensity`, rotation about Y: prefiltered at build time per
  roughness (GGX, like PMREM) and lit as Three.js's MeshStandardMaterial does
  (split sum with multiple scattering). It replaces the ambient hemisphere for
  that material.
- `userData.threefold.shadow = false` casts no sun shadow (the mesh uses a
  material the shadow pass skips; skinned and morph meshes always cast).

Lighting in Defold: the first DirectionalLight is the sun (with a shadow map
fitted to the scene), ambient/hemisphere lights become a sky/ground
hemisphere for fill and reflections, every PointLight and SpotLight (Three.js
units, `distance` as range, SpotLight `angle` and `penumbra` as the cone), and
the player's flashlight. There is no light limit: point and spot lights go
into a float light texture with a world-space grid listing the lights that
reach each cell (`packages/compiler/lightgrid.mjs`), and each pixel shades
only its cell's lights (up to 128 per cell). Give lights a `distance` so
cells stay short; `distance: 0` (unlimited) reaches every cell. A light
inside a moving object (a clip, a script) moves with it: the runtime rewrites
its position and direction every frame and re-lists the cells it reaches
(`scenes/moving_lights.js`, `compare --tour sweep`). Scripts change intensity
and colour (`setLight`). The reference: `scenes/lights.js` (12 point and 3
spot lights).

**Light probes** provide indirect lighting for moving and static objects.
- `THREE.LightProbe`: its L2 spherical harmonics (× `intensity`; position
  ignored, as in Three.js) are added to every lit surface's indirect diffuse.
- A **LightProbeGrid** samples half a cell along the surface normal.
  Inside a grid, Three.js and Defold blend up to eight neighboring
  probes using trilinear interpolation.
  For overlapping grids, the last by `priority` wins. Samples outside
  every grid receive no grid lighting.
- Three.js's own `LightProbeGrid` (examples/jsm) bakes on the GPU with
  WebGPU only; make grids with `probeGrid()` from `threefold/authoring`
  (the same object, with CPU data WebGLRenderer reads natively) and fill
  them, or a `LightProbe`, with `bakeProbes()`:

```js
const grid = probeGrid({ size: [5, 2.8, 5], position: [0, 1.4, 0], resolution: [7, 4, 7] });
root.add(grid);
bakeProbes(grid, root, { samples: 256, bounces: 2, exclude: (o) => o === ball });   // leave moving things out
```

  The bake traces each probe's `samples` rays in plain JS (same result in
  the compiler and the browser preview): diffuse surfaces (material colour,
  not textures) lit by the scene's lights with shadow rays, ambient and
  hemisphere light, emissive surfaces and the background colour, plus
  `bounces` passes of probe-lit bounce light. `exclude(object)` leaves out
  moving or switchable meshes and lights; `lights(light)` filters lights.
  Probes inside geometry come out dark (`stats.inside`); keep grids inside
  rooms. Specular and textures are not traced.
- Run `bin/threefold compare scenes/probes.js --tour slide --max-changed 0.001`
  for a ball moving between red and green walls. Add `--set probes=pattern`
  for overlapping grids. `tests/probes.test.mjs` checks the bake against
  analytic cases (uniform sky, half sky, the furnace with bounces) and an
  independent area-sampling integrator (emissive panel, occluder, point and
  spot light, colour bleed). It checks both the CPU sampler and the lit
  fragment shader against the Three.js 3D texture layout.

### Materials

ThreeFold has no material library of its own: materials are Three.js
materials, translated as described under Three.js support
(`MeshStandardMaterial`/`MeshPhysicalMaterial` faithfully, with all their
maps; Basic, Lambert, Phong and Toon approximated). Colors are authored in
sRGB; the shader lights in linear space. Materials with `opacity < 1` and
`transparent: true` are rendered in a separate transparent pass.

## Interactive scenes, the player and tours

A scene that exports `player` gets a first-person player in Defold: the
object `player`, running the standard script `stdlib/player.ts` (an ordinary
script, not part of the runtime core): kinematic capsule (radius 0.24 m,
1.8 m tall), gravity, collision with world geometry, WASD/arrows, mouse look,
E or click to use what the crosshair points at, F flashlight, Shift to run.
It holds the inventory (`stdlib/inventory.ts`). `player: { script: './scripts/my_player.ts', props }`
replaces it; tours drive whichever script it is through the messages `pose`,
`walk` and `use` (see the top of `stdlib/player.ts`).

You can also [extend the first-person controller](docs/scripting.md#extending-the-first-person-controller). Import its default script and `moveLocal`, `turn` and `use` from `threefold/stdlib/player`. See `scenes/scripts/depot.ts` for a touch stick and off-center picking. The Bellwether `touch` tour drives a complete assignment with taps and drags.

```js
export const player = { spawn: { position: [0.8, 0.01, 1.05], yaw: 10 }, fov: 70,
  flashlight: { intensity: 25, angle: 24, range: 10 } };
```

Every interactive object runs a gameplay script (below). The standard ones:
drawers slide, hinges swing, collectibles go to the inventory; `persistent`
objects save the state fields their script lists. A moving part stops 2 cm
short of the player and emits `blocked`, resuming when they move; pressing
use while it moves reverses it. Static world geometry hides what's behind it
from `use`; an object whose script is `reachInside` (a collectible) inside a
container is reachable only through the open container.

### Generated scenes and controls

Use `threefold/generators/<name>` and `threefold/astrobotany` in authoring code. Each generator returns ordinary Three.js geometry, a texture or a plan that can also supply gameplay props. See [examples and limits](docs/generators.md). A tour may be a function of validated parameters that returns steps. Use `until` to wait for matching Defold state and `input.touch` to drive a swipe. See [tour steps](docs/verification.md#testing-generated-layouts).

An exported scene `bindings` map replaces the first-person defaults. Use named actions for keys, mouse, gamepad and touch as described in [scripting](docs/scripting.md#scene-input-bindings).
Use `captureInput(self)` to give a script exclusive control and `captureInput()` to release it. Use `inputFocus()` to read the owner. In `onInputFocus(self, active)` clear held controls on loss. Use `onWindow(self, event, data)` for Defold window focus and resize. Follow the starter `pause` tours to [check audio output](docs/verification.md#checking-sound-and-silence). Bellwether's radio shows how to use `player()?.eye` and `player()?.direction` to return to the player's view.
For sprite animation use [setFrame](docs/scripting.md#sprite-atlases). For editable terrain use `heightfieldVertices` and `litVertices`. Both patterns run in the games' TypeScript scripts.

### Gameplay scripts (TypeScript, compiled to Lua)

Behaviour is code you write; nothing is limited to a built-in list. Name a
script on any object, with properties:

```js
b.moving('lamp', [0, 1.4, 0], { script: './scripts/lamp.ts', persistent: true, props: { light: 'lamp_light', intensity: 9 } }, () => { ... });
```

```ts
// scripts/lamp.ts — paths are relative to the scene file
import { defineScript, emit, save, setLight } from 'threefold/runtime';
export default defineScript<{ light: string; intensity: number }, { on: boolean }>({
  persist: ['on'],                                  // saved when the object is persistent
  init(self) { self.state.on = false; setLight(self.props.light, 0); },
  onLoad(self) { setLight(self.props.light, self.state.on ? self.props.intensity : 0); },
  onUse(self) {
    self.state.on = !self.state.on;
    save();
    setLight(self.props.light, self.state.on ? self.props.intensity : 0);
    emit(self, self.state.on ? 'lamp_on' : 'lamp_off');   // tours assert on events
    return self.state.on ? 'on' : 'off';                   // the `use` result
  },
});
```

- Scripts are TypeScript, type-checked against the **full Defold API**
  (`go`, `vmath`, `physics`, `msg`, `sound`, ...; @ts-defold/types matched
  to the engine version) and compiled with TypeScriptToLua during
  `validate`/`compile`. Type errors fail the build with `file:line:col`.
  Vector maths: `a.add(b)`, `a.sub(b)`, `v.mul(2)`, `q.mul(r)` compile to Lua
  operators. Scripts may import other `.ts` files; npm packages are not supported.
- Call `save()` at a checkpoint to write each persistent object's `persist` fields. Restore derived visuals in `onLoad`. A scene can export `saveKey` as a string or a function of its parameters to separate generated levels. Otherwise saves use the scene ID. See [saving progress](docs/scripting.md#saving-progress).
- Hooks: `init` (start and after reset; emit nothing here), `onLoad` (saved
  state was restored into `self.state`), `update(self, dt)`, `onUse`,
  `onAnimation(self, event)` (scene clip markers and completion),
  `onMessage(self, message, data, from)` (its return value is `send`'s),
  `onInput(self, actionId, action)` (Defold input, exclusive when captured),
  `onInputFocus(self, active)` (capture changes), `onWindow(self, event, data)`
  (window changes), `onDefoldMessage(self, messageId, message)` (engine messages such as
  physics contacts, for game objects with `/threefold/runtime/relay.script`). `self`: `id`, `go`, `props`,
  `state` (published: tours assert `objects: { id: { field } }`), `meta`
  (target box, parent, anchors, custom), `base_pos`/`base_rot`, `moving` and
  `blocked` (`settle` and `use` wait on `moving`).
- API (`threefold/runtime`, typed in `packages/scripts/types/runtime.d.ts`):
  `emit`, `save`, `object(id)`, `objects()`, `send(id, message, data)`,
  `setEnabled`, `playerClearance(self, pos, rot)`, `clock`,
  `setLight(id, intensity, color)`, `getLight`, `setMorph`, `getMorph`,
  `getInstanceCount`, `getInstance`, `setInstanceTransform`, `setInstanceColor`,
  `setInstanceVisible` (zero-based indices, local coordinates, sRGB colors),
  `setUniform(target, name, value, index?)` (a translated ShaderMaterial's uniform),
  `meshes(self)` (for `go.set(url, 'emissive', ...)`), `player()`; and for a
  player script: `pick(from, to)` (the crosshair's ray), `rayHits`,
  `useObject(id)`, `aimPoint(id, eye)`, `publishPlayer(pose)` (the camera
  follows it), `setFlashlight`/`flashlight`.
- A script error doesn't stop the game: it becomes a `script_error` event
  (with the Lua traceback) that fails tours.
- The standard library (`stdlib/*.ts`, use as `script: 'threefold:<name>'`):
  `player`, `hinge`, `slider`, `collectible`, `switch`, `button`,
  `inspectable`, plus modules to import from a game's scripts as
  `threefold/stdlib/<name>`: `inventory` (`inventory.add|remove|count`),
  `lock`, `moving`, `clearance`, `grid-ray`, `grid`, `picking`, `arc-length`, `stick`, `heightfield`, `dynamic`, `atlas`, `pointer`, and the
  optional perspective post-processing pipeline in `stdlib/postfx/` (see
  `stdlib/postfx/README.md`). They are ordinary scripts: read them as
  examples, copy and change them.
- For editable geometry and texture masks, use [threefold/stdlib/dynamic](docs/components.md#editing-mesh-and-texture-resources-at-runtime).
- For custom cameras and digging, see [camera picking and grid traversal](docs/components.md#camera-picking-and-grid-traversal).
  Use `picking` for screen rays, `grid` for 3D cell intervals, and `grid-ray` for
  edge-connected XZ steps. Each works in scene scripts and lifecycle components.
- Scripts run only in the Defold game (HTML5 and native). The browser
  preview shows the scene, not behaviour; prove behaviour with tours.
- The reference: `scenes/circuit.js` (pressure plate, fuse box and lamp,
  entirely scene scripts in `scenes/scripts/`), six tours.

### Native builds

`tour --target native` and `verify-build` build the desktop bundle for this
machine with bob (`preview/dist-arm64-macos/` on Apple Silicon) and drive
it over the bridge's TCP transport (enabled only by the automation's
`THREEFOLD_BRIDGE_PORT`; each run gets its own save folder). Desktop tours with `input` steps are
**unverified** by default. Pass `--native-input actions` to `tour --target native`
or `verify-build` to drive the script host through its generated bindings.
This leaves operating-system input and physical device mappings unverified.
Use the HTML5 target for browser input events. Native screenshots require
macOS 14 or later, Swift command line tools and Screen Recording permission.
Everything else (walk through
physics, look, use, settle, reload, reset, assertions) runs natively.

### Functional contracts (`functional` from `threefold/authoring`)

Build gameplay objects as contracts. The contract owns behaviour (collision,
interaction box, pivot, travel, anchors, persistence); the art is a
substitutable slot. `--visual graybox` (any command) shows stand-ins with
identical behaviour; `compare --behavior` proves it.

```js
const door = functional.door({ id: 'door', width: 0.86, height: 2.03, thickness: 0.04,
  hinge: 'left', swingDegrees: 95, swing: 'away', duration: 0.8, latchSound: 'door_latch' });
door.setVisual(panelDoor);                      // (contract) => Object3D, origin bottom centre, front +Z
door.root.position.set(0.8, 0, 1.66);           // origin: centre of the opening, on the floor

const cab = functional.cabinet({ id: 'cabinet', width: 0.9, height: 0.95, depth: 0.46,
  drawers: 3, drawerIds: ['drawer_1', 'drawer_2', 'drawer_3'] });
cab.setVisual(carcassVisual);
for (const d of cab.drawers) d.setVisual(drawerVisual);

const tape = functional.item({ id: 'cassette', item: 'cassette_tape', size: [0.1, 0.014, 0.064] });
cab.drawers[1].put(tape.root, [0.1, -0.02]);    // on the drawer's floor; throws outside it
```

Also `functional.drawer({ id, width, height, depth, travel, … })` on its own.
Behaviour metadata in a visual is stripped with a warning, and a visual more
than 3 cm outside the contract's envelope is reported (`visual:` warnings).
Contract and visual are in the IR (`contract`, `visual`) and in `inspect`.

A **tour** drives the native game the way a player would and checks the
outcome. `walk` moves the player through physics (it reports `reached: false,
blocked: true` when collision stops it); `use` acts on what the crosshair
points at; only `player` (teleport) and `interact` bypass gameplay, and they
are for setup and inspection, not for proving that something works.

```js
// Add this entry inside the tours object in scenes/room.js.
collect: [
  ...enter,
  { walk: AT_CABINET },
  { look: { object: 'drawer_2' } },               // aims at the face turned towards the player
  { use: true, expect: { object: 'drawer_2', result: 'opening' } },
  { settle: true },
  { look: { object: 'cassette' } },
  { use: true, expect: { result: 'collected' } },
  { assert: { inventory: { cassette_tape: 1 }, objects: { drawer_2: { open: true } } } },
  { screenshot: 'collected' },
],
```

Steps: `screenshot`, `view`, `camera`, `player`, `walk`, `look`, `use`,
`input`, `until`, `reset`, `reload`, `fps`, `interact`, `settle`, `flashlight`, `wait`,
`assert`. A failed `use` reports what the ray hit.

- `{ input: { press: 'e' } }`, `{ input: { hold: 'w' | ['w', 'a'], seconds } }`
  (game seconds), `{ input: { mouse: [dx, dy], steps } }` send **real key and
  mouse events** in HTML5 via Defold's own input system. For state-driven holds,
  replace `seconds` with `until: { objects: { ranger: { crossed: true } } }` and an optional `timeout`.
  The driver releases the keys on success or timeout.
- `{ input: { touch: [[0.5,0.7],[0.2,0.6]] } }` sends a touchscreen swipe in HTML5 Defold tours. Coordinates are fractions of the canvas from its top left. One point sends a tap. Fixed-camera scenes can receive input without a first-person player.
- Every playable starter has a [controller tour](docs/verification.md#testing-controller-input). Use `{ input: { gamepad: { left: [.7,0], buttons: ['RPAD_DOWN'] }, seconds: .2 } }`. The HTML5 driver simulates a standard browser gamepad. Use `disconnect: true` in `gamepad` to test losing a held control. Bind `DISCONNECTED` and clear held actions. [stickInput](docs/scripting.md#reading-analog-sticks) reads signed axes per update.
- Use `player` bounds or `near` with `within` in `until`, `input.until` and `assert`. The Bellwether touch tour uses `z_min` to reach the radio. Its controller tour uses `yaw_max` and `pitch_min` in degrees to stop a turn.
- Bind `mouse.WHEEL_UP` and `mouse.WHEEL_DOWN` for scrolling. Test one step with `{ input: { wheel: 'up' } }` or `'down'`. See Bellwether's `dispatch` tour.
- Use `--viewport 390x844` on HTML5 tours or `record --drive` to check [responsive layouts](docs/components.md#responsive-layouts). For a fixed camera layout, `display.fitCamera: true` keeps the logical frame visible and maps scene input to it. After Hours uses `display.html5ScaleMode`, `window.get_size()` and `screenPoint` for its own layout.
- For first-person mouse look, use [mouseCapture](docs/scripting.md#capturing-the-mouse) from `threefold/stdlib/pointer`. Pass only genuine mouse presses to `accept(pressed)` after resolving any matching touch. Release on focus loss and shutdown.
- All five starters use [inputMethod](docs/scripting.md#switching-control-prompts) from `threefold/stdlib/input`. Feed it actions for one player and read once per update to switch prompts. The default follows the platform or primary browser pointer until the first action. Bind `DISCONNECTED` to a distinct action and reset the method and held controls there.
- Use `input.fingers` for [multi-touch gestures](docs/verification.md#multi-touch-gestures). Hold the last frame with `until` or `seconds`. Use [pointerInput](docs/scripting.md#mouse-and-touch-together) for fast taps and duplicate mouse events.
- `{ input: { click: [0.5,0.5] } }` clicks the center of the canvas. Use `point` to move the pointer without clicking.
- `{ until: { objects: { deck: { catchable: true } } }, timeout: 2 }` waits for matching Defold state. The default timeout is five game seconds.
- `{ wait: seconds }` waits game seconds (the game's own clock, so a slow
  frame can't shorten it; wall seconds in the browser preview).
- `{ settle: true }` waits until moving parts arrive; a part the player blocks
  fails it unless `expect: { blocked: ['id'] }`.
- `{ reload: true }` reloads the page, keeping saved state (persistence);
  `{ fps: 30 }` sets the frame rate (`tour --fps 30` for a whole tour).
- `{ reset: true }` restores the initial state: objects, inventory, the event
  log, and the player at spawn.
- `assert` checks `inventory`, `objects` (`open`, `t`, `collected`, `on`,
  `position`), `lights` (by id: `intensity`, `color`, `position` and
  `direction` where a moving light is now), `player` (`near` + `within`, or `x_min`/`x_max`/`z_min`/`z_max`),
  `events` (partial matches that must occur in this order), `no_events` and
  `counts` (`{ 'collected:cassette': 1, latched: 2 }`).
- Events: `opening`/`closing` when a slider or hinge starts moving,
  `opened`/`closed` when it arrives, `latched` when a door actually shuts,
  `blocked` when the player is in the way; `collected`, `switched_on|off`,
  `locked`, `inspect`. Each carries `object`, `t` (game seconds) and `seq`.

Prove behaviour with **paired runs**, one tour each: the intended path, an
alternative, failures (what must *not* work), recovery, reset and
persistence. The references: `scenes/door.js` (nine tours: blocked swing,
reversal, repeated input, latch counts), `scenes/cabinet.js` (wrong drawer,
collect once, closed drawer, persistence across a reload) and `scenes/room.js`
(the end-to-end fixture). Run them with
`bin/threefold tour <scene> --tour all`. Then check that the tests can
fail: break the behaviour on purpose (e.g. remove the door's `solid`) and
confirm the tours fail before trusting them.

## How rendering and screenshots work

- `compile` runs the source in Node, normalizes the Three.js tree into the IR
  (`generated/<id>/scene.ir.json` + `.bin`), compiles it (batches per material +
  zone + motion group, collision bodies, interactive objects) and writes Defold
  `.buffer`/`.mesh` resources, `preview/main/preview.collection` and
  `preview/main/generated/scene.lua`.
- `build` bundles `preview/` for HTML5 with `tools/bob.jar` (offline, with
  Java 25+). Captures open the bundle in headless Chromium (WebGL through
  SwiftShader); no display or cloud build is involved.
- The browser target runs the same source directly in Three.js
  (`packages/preview/browser/`), with the same UVs, views and staging.
  The two agree to within a few percent (`compare`); Defold is the reference.
- The Defold renderer: forward PBR (GGX), sun with a 2048² PCF shadow map,
  clustered point and spot lights (a light texture), hemisphere ambient and
  reflections, ACES tone mapping,
  opaque then transparent pass.

## Troubleshooting

- **A page never becomes ready.** The error lists the page's errors and failed
  requests; read them first.
- **Walls washed out / renderers disagree.** Run `compare`; then isolate with
  the calibration fixtures in `tests/fixtures/` (white box, exported textures,
  point light), one variable at a time.
- **Bricks or tiles turned sideways, or a texture stretched across pieces.**
  Set `userData.threefold.uv` on the material: `'world'` for building
  surfaces, `'box'` for meter UVs along each piece (see Metadata); then the
  texture's `repeat` is per meter.
- **`use` hits nothing.** The result lists what the ray hit; check `look`
  targets and the interaction box (`inspect`).
- **Shadow acne or detached shadows.** Bias is in `draw_shadow_map` in
  `preview/main/renderer/preview.render_script`; report the source and view.
- **`render` exits 3.** The message includes the bob log path
  (`preview/build/bob.log`) or the page errors.

## Not implemented yet

Don't call or invent these: clearcoat, sheen and transmission maps, round-trip Defold project export to glTF (Studio can save scene art as GLB),
WebP/KTX2 images and Draco/meshopt in glTF, the
architecture API (rooms, buildings, portals), transparent morph or skinned
meshes (drawn opaque), lightmap baking (authored light maps are translated), Three.js's GPU (WebGPU) probe-grid bake (use `bakeProbes()`), reflection probes, lighting states,
reverb and audio effects (sound() is distance and pan only), THREE.Audio
objects themselves (use sound()), console bundles (they need
Defold's licensed console SDKs), native OS input injection, native screenshots without Screen Recording
permission on macOS, native replays, Windows/Linux desktop verification (only the
host's platform is built), matched-revision benchmarks on reference
hardware (replay frame times are headless SwiftShader), the asset gallery,
running scripts in the browser preview, functional contract helpers other
than door, drawer, cabinet and item (write a script instead); for
ShaderMaterials: hook materials (`surfaceMaterial`), render targets not
drawn by a declared pass, cube / 3D textures as uniform values, passes
changed from scripts, translated shaders on morph or viewmodel meshes,
customDistanceMaterial, uniforms animated
by clips.
