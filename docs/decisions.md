# Technical findings and decisions

## Milestone 1: build, render and screenshot without the editor (2026-12-16)

### Screenshots: HTML5 bundle plus headless Chromium
- macOS `screencapture` fails from agent sessions ("could not create image
  from display") without the Screen Recording permission. It also needs a
  visible window on a logged-in display, which the headless build Mac doesn't
  have.
- Defold has no Lua API for reading back the framebuffer. In-engine capture
  would need a native extension, and native extensions are compiled on
  Defold's build server.
- **Decision:** bundle the preview for `wasm-web` with bob. bob ships the
  prebuilt web engine, so this works offline as long as the project uses no
  native extensions. Load the bundle in headless Chromium (Playwright, WebGL
  through SwiftShader) and capture the canvas. The game sets
  `window.threefold_ready` after a few rendered frames, which gives a
  deterministic point to capture.
- Trade-off: the image comes from WebGL, not desktop OpenGL or Metal. Shader
  precision can differ slightly from a desktop build.

### Build-time baking, not runtime mesh construction
- Defold components can't be created freely at runtime. Meshes need a
  `.mesh` resource and a game object. The CLI therefore bakes assets in plain
  Lua at build time into `.buffer`/`.mesh` files and a generated collection.
- The runtime (`preview/main/preview.script`) only reads
  `main/generated/scene.lua` (views, material constants, lights).
- Static parts are merged per material. Movable parts and their children
  stay separate meshes, so they can be animated later.

### Bugs found and fixed while building the loop
- **Shader spaces:** the vertex shader passed view-space position and normals,
  while the fragment shader lit them as world-space. The material uses
  `VERTEX_SPACE_WORLD`, so the shader now passes world-space values through.
- **Color management:** sRGB-authored colors were lit as linear and then
  gamma-corrected again, which washed them out. Inputs are now linearized,
  with ACES tone mapping at the end.
- **Primitive winding:** cylinder, cone and torus were entirely wound
  inside-out, and wedge and capsule partly. The old shader hid this by
  flipping back-face normals; backface culling made it visible. All
  primitives now end in `orient_to_normals` and `remove_degenerate`.
- **rounded_box:** the bevel strips were zero-area (12 slits per box) and the
  corner triangles used the wrong points. It is now watertight.
- **capsule:** the equator ring was skipped, leaving a gap between each cap
  and the cylinder.
- **Textures:** a `texture:` path inside a material sampler isn't compiled
  by bob. The engine crashed in `ResMeshCreate`. Textures now go on the mesh
  component (`textures:` in the `.mesh` file), where bob discovers and
  compiles them.
- **Transparency:** glass drew in the opaque pass and hid what was behind it.
  It now uses a separate `model_transparent` tag, drawn after opaque geometry
  without writing depth.

### Renderer abstraction
- The preview uses a small forward "fallback" renderer
  (`preview/main/renderer/preview.render_script`). Assets only depend on the
  `threefold.material` constants and the `model`/`model_transparent` tags, so a
  different pipeline (e.g. Defold-BRDF-Deferred-Rendering-V2) can be swapped
  in later without changing asset code. That project hasn't been evaluated
  yet; it is scheduled for Milestone 5.

### Known limitations
- Only the sun casts shadows; point lights don't.

## Textures and materials

### Texture coordinates
- Materials are Three.js materials; textures keep the geometry's own UVs. A
  material or mesh can ask for meter UVs with `userData.threefold.uv`: `box`
  (planar per triangle, U along the piece's longer side, so grain follows
  boards) or `world` (world coordinates, V up, so brick courses stay level
  across pieces). The compiler and the browser preview share `scene/uv.mjs`.

### Shader
- Three samplers: `tex0` albedo (sRGB), `tex1` normal, `tex2` ORM. Unused
  slots up to the last used one are filled with 8×8 neutral textures.
  `tex_params` = (albedo on, repeats per meter, normal strength, ORM on).
- Tangent frames are derived per pixel from screen-space derivatives, so
  meshes need no tangent stream.
- Normal Z is reconstructed from X and Y, so two-channel normal maps (blue
  left empty, as some exporters write them) work; reading blue as-is turned
  surfaces white.
- Mipmaps come from `preview/threefold.texture_profiles`. Without a profile,
  Defold uploaded single-level textures, and normal-mapped surfaces sparkled.

## Shadows

### Evaluation of Defold-BRDF-Deferred-Rendering-V2 (December 2026)
- License CC-BY 4.0. Upstream is tested on Defold 1.11 only.
- It needed a real port to build and run on 1.14.2, checked call by call
  against the 1.14.2 API reference (`ref-doc.zip` for engine 6e41e89):
  - the builtin `quad.dae` mesh is gone (replaced with a small glTF quad);
  - `render.BUFFER_*`, `FILTER_*`, `WRAP_*` and `STATE_*` moved to
    `graphics.*` enums;
  - `physics.set_listener` became `physics.set_event_listener`. It is per
    physics world and batches events, so it must be registered from a script
    inside the collection that owns the physics objects;
  - per-resource live update (`liveupdate.get_current_manifest`,
    `store_resource`, `collectionproxy.missing_resources`) was replaced by
    mounted archives (`liveupdate.add_mount`).
- After the port it renders in headless Chromium (SwiftShader).
- It is not adopted:
  - its shadows are point and spot cubemaps only, with no directional (sun)
    light;
  - it brings its own game framework (Core/World/level scripts, collection
    proxies, model components, tangent streams);
  - we would own the 1.14 port.

  Its techniques (cubemap PCF, tiled light culling) remain the reference for
  point-light shadows in interiors.

### Sun shadows in the ThreeFold renderer
- A depth-only pass from the sun into a 2048² depth texture
  (`render.TEXTURE_BIT`, so it can be sampled), drawn with the
  `threefold_shadow` override material (`render.enable_material`). The
  orthographic frustum is fitted to a sphere 1.8× the asset's framing radius,
  so the shadow it casts on the ground is included.
- `threefold.fp` takes 16 Poisson-disk PCF taps, rotated per pixel.
- Acne is handled by a normal offset in the vertex shader (1.5 shadow texels)
  plus a slope-scaled depth bias of about one texel, capped at six texels.
- Shadows apply only to direct sunlight. Ambient light, environment light and
  point lights are unaffected.
- The baked ground contact shadow is reduced to soft ambient occlusion, so
  the two don't double up.

## v2.1 P0: playable foundation (2026-12-16)

### Functional contracts own behaviour; art is a slot
- `functional.door|drawer|cabinet|item` emit the collision, interaction box,
  pivot, travel and persistence. A visual is sanitized: behaviour metadata is
  stripped with a warning, and fit is checked against the envelope (3 cm).
- **Decision:** prove art substitution by running every tour with graybox
  and with final visuals and diffing the outcomes (`compare --behavior`),
  not by comparing metadata.

### A moving part never goes through the player
- Each frame the motion is swept in sub-steps (5° for hinges) against the
  player's capsule; the part stops 2 cm short and emits `blocked`.
- Found by the room's `recovery` tour: a player standing against a door
  overlaps its interaction box, and the old "already overlapping, so let it
  move" rule let the door sweep them behind it.
- **Decision:** while overlapping, a part may only move to poses that don't
  reduce the signed clearance (it may move away, never deeper).
- `settle` returns when the remaining motion is blocked and fails the tour
  step unless that was expected.

### `use` respects occlusion
- Static world geometry occludes. The colliders of moving parts don't
  (players reach into open drawers). A collectible behind the first
  interactive hit wins only if it is inside that object.
- Found by a mutation check: previously the tape could be taken through a
  closed drawer.

### Frame-locked input recording
- Page-side frame counting (`requestAnimationFrame`) and bridge-sampled state
  could not reproduce a run: the door's swing differed by a frame.
- **Decision:** the game runs with a fixed step (`?fixed=60`) and publishes
  its frame number. Events are stored against game frames and dispatched
  before the same frame from a `requestAnimationFrame` callback registered
  ahead of the game's. The state trace is kept by the game itself.
- Replays now match exactly, run after run. Key holds in tours are measured
  in game time.

### Integrity and clean builds
- SHA-256 manifests over every compiler-owned directory and the bundle. The
  compile verifies its own output before promotion.
- `--no-build` refuses a bundle built from other resources: a stale bundle
  had silently been reused.
- `verify-build` copies the bundle outside the workspace and serves it
  statically with DNS blocked except localhost
  (`--host-resolver-rules`). Every tour and recording runs against the copy.

### Textures from Three.js materials
- A JS PNG codec, no native dependencies.
- Albedo is written as sRGB. The ORM map packs AO, roughness and metalness
  with the material's factors baked in, because the shader reads ORM values
  directly. Texture transforms are baked into the UVs.
- The browser preview's environment gradient was upside down (a DataTexture
  row 0 is the bottom of the map), and it cast no sun shadow unless the
  source set `castShadow`. Fixing both brought `texture_export` to 0.9% mean
  difference.

### White and black specks were an arithmetic blowup, not aliasing
- Hard white and black pixels in Defold only, along steep normal-map
  detail. Geometric specular antialiasing made no difference, which ruled
  aliasing out.
- Cause: `specular = D·G·F / (4·n·v·n·l + 1e-7)`. At mediump, `1e-7` is 0,
  and `n·v → 0` on edge-on mapped normals gave infinity (white). A
  negative, unclamped `n·v` in the Smith term gave black.
- **Decision:** the height-correlated Smith visibility term, as in Three.js,
  with saturated dot products and a mediump-safe epsilon, plus
  `precision highp float`.
- Result: `adv_corner` went from 6.9% to 5.2% mean difference, and pixels
  off by more than 10% from 7.4% to 3.4%.
