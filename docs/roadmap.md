# ThreeFold SDK roadmap

**20 December 2026** · Tested on the `release` branch at [`75e6928`](https://github.com/itsthisjustin/threefold/commit/75e6928e363ca16c69bee2d493b6470e8dd3cece)

ThreeFold lets people and coding agents author worlds in Three.js, write
gameplay in TypeScript and ship games in Defold. The next priority is to
keep dense scenes responsive on desktop and mobile while improving lighting.

**Next up** — Measure the triangles and draws each pass submits in existing
Studio scenes and starter games. Use those measurements to evaluate shared
geometry and level of detail. For lighting, measure the cost of blending
light probes on device and test what real-time ray tracing adds to the fjord.

## What works today

- [Studio](generators.md) has 11 seeded generators, including landscapes,
  streets and furnished interiors. Authors can save recipes, export assets
  and reuse the generators in code.
- [Five playable starters](starters.md) use TypeScript scene scripts.
  [Project builds](components.md#building-a-game) support a custom game loop,
  HUD, input, audio and effects. Existing Defold projects can
  [compile components](components.md#integrating-an-existing-defold-collection) separately.
- [Custom GLSL and declared passes](authoring.md#custom-shaders-and-render-passes)
  support script-controlled uniforms, render targets, depth reads and
  post-processing. Source comments refer to shader translation as “R1, Path A”.
- The compiler batches static geometry by material, motion group and zone.
  [Factories](spawning.md) let scene scripts create, clone, parent and
  remove rigid objects with collision and picking. [Pools](instancing.md#reuse-pool-slots)
  recycle Model slots for visual effects.
  It supports [skinning, morphs and sampled clips](authoring.md#gltf-animation-rigs-skinning-and-morphs).
  Scripts can [edit mesh and texture buffers](components.md#editing-mesh-and-texture-resources-at-runtime)
  and [control the camera](components.md#controlling-the-camera-and-spotlight).
- [The CLI](verification.md) compares Three.js and Defold images, drives
  gameplay tours, replays recorded inputs in HTML5 and checks clean bundles.
  Native tours exercise the desktop build.

The SDK builds for the native host and HTML5. Its [project-only export](cli.md#debug-a-standalone-game)
gives **ThreeFold Editor** a Defold project and TypeScript debug mappings.
The separate editor handles device deployment, remote debugging and hot reload.
The [public site](https://github.com/itsthisjustin/threefold-site) pins an SDK
revision for the hosted Studio and guides.

## Geometry baseline

The fjord's forest adds **77,460 triangles without adding a batch** because
the trees and terrain share a material. Last Stop has fewer triangles than
the forested fjord and many more batches. Measure both to find out where
the renderer spends time.

| Scene | Triangles | Batches |
| --- | ---: | ---: |
| Fjord | 201,734 | 4 |
| Fjord without trees | 124,274 | 4 |
| Two-floor interior | 84,766 | 43 |
| Bellwether depot | 88,188 | 83 |
| Last Stop | 146,528 | 321 |

Reproduce the rows in order on `75e6928` with the commands below. The table
uses `stats.triangles` and `stats.batches` from the compiler. The separate
`stats.draw_calls` field estimates draws from batches. Actual submissions
depend on camera culling, shadows and other passes.

```sh
bin/threefold inspect gen.landscape --set seed=83 --set terrain=fjord --json
bin/threefold inspect gen.landscape --set seed=83 --set terrain=fjord --set forest=0 --json
bin/threefold inspect gen.interior --set seed=281 --set floors=2 --set walls=full --set display=stacked --json
bin/threefold inspect starter.bellwether --set seed=37 --json
bin/threefold inspect starter.wave_shooter --set seed=331 --json
```

## Measure frame cost first

**Proposed.** Connect the compiler counts to the frame times already in
[`replay.json`](verification.md#4-frame-locked-record--replay). For a fixed
camera path, record geometry bytes, visible objects, triangles and draws
per pass, peak memory, and median and 95th percentile frame times. Include
the SDK revision, scene settings, resolution, build variant, device and
graphics backend.

Use the fjord's `shoreline` and `aerial` views for distant detail,
the [interior's native `upstairs` route](generators.md#furnish-a-building)
for rooms hidden behind walls and floors, and Last Stop's `survive` tour for
moving characters and effects. Change one variable per run. The
[full Bellwether game](components.md#full-game-acceptance) adds a larger
integration check when its separate checkout is available.

**Route checks on `75e6928`.** The interior tour passed on macOS. Both
tours passed in headless HTML5 on SwiftShader at 320×180. At 1280×720
the interior walks timed out and three assertions failed. Keep the native
Last Stop window in focus during playback, since the game pauses on focus
loss. Discard interrupted runs before comparing frame times.

**Done when** an author can identify which pass and which geometry account
for a change in frame cost. Report software-rendered browser checks separately
from measurements on a Mac and a physical iPad.

## Reduce geometry cost

### GPU instancing

**Available.** Large groups of [ordinary meshes](instancing.md#automatic-sharing)
and compatible `THREE.InstancedMesh` sets share indexed geometry
in Defold’s lit and shadow passes. Use `instances: 'dynamic'` to edit individual
transforms, tints and visibility from TypeScript. The compiler reports why
other inputs expand. See [GPU instancing](instancing.md) for selection rules,
the isolated Model probe, production benchmarks and verification commands.

At 1,000 boxes, the compiled geometry fell from 2,160,112 bytes to 1,837.
Metal and WebGL traces showed one indexed draw per pass. In the close-up,
the camera drew 193 copies and the sun drew all 1,000. The physical iPhone
test ran 1,000 moving hexagonal columns at about 60 FPS. The expanded scene
also reached the display limit. Large static fields can take longer to draw
with individual Models, so measure the game on the intended device.

### Visible detail and loading

**Proposed.** Test spatially smaller batches and camera-dependent levels of
detail on the fjord. A large batch can remain visible when only a small part
of it is on screen. Smaller batches make culling more selective but can add draws.

**Done when** the moving camera selects one detail level per object, cuts
submitted triangles in distant views and preserves silhouettes, shadows and
collision. Check both directions across each threshold. Report the draw and
frame-time tradeoff against the same scene at full detail.

Consider streaming only if loading time or resident memory still exceeds a
game's budget. Use an existing district or multi-floor layout to verify that
crossing a boundary preserves collision, interaction state and saves.

## Improve lighting and ray tracing

**Available.** The CPU traces rays against triangles for [ambient occlusion](components.md#interior-contact-shadows)
and [diffuse light probes](authoring.md#lighting-and-light-probes) at build time.
Defold uses the baked results alongside shadow maps and moving lights.
The [fjord generator](generators.md#generate-a-landscape) creates a reflection
panorama from the terrain and sky. The separate [shallow-water effect](components.md#reflecting-nearby-objects-in-shallow-water)
traces a local obstacle map at runtime. General real-time ray tracing against
scene triangles is still an open question.

### Light probe interpolation

**Fixed since the baseline.** The Defold shader now blends up to eight probes
using the fractional position along each grid axis. This removes the blocks
of light that appeared on floors, walls and moving objects. The regression
test in `tests/probes.test.mjs` runs the shader lookup before tone mapping
and compares it with the Three.js grid lookup.

```sh
bin/threefold compare scenes/probes.js --tour slide --max-changed 0.001
bin/threefold compare scenes/probes.js --set probes=pattern --tour slide --max-changed 0.001
```

Across the three poses in the baked room, the share of pixels differing
from Three.js by more than 10% fell from 0.29–0.33% to below 0.01%.
The overlapping grids in `pattern` make the error easier to catch. The
same measure fell from 43.7–44.9% to below 0.01%.

**Color matching.** Defold now uses the Three.js ACES filmic curve and
sRGB transfer functions by default. The mean RGB difference across the
three baked-room poses fell from 3.82% to 0.11% on WebGL 2 with Metal.
The synthetic overlapping grids averaged 0.12%. Other lighting and
material differences still depend on the scene. Measure the cost of the
extra probe texture reads on the target device.

```sh
bin/threefold compare scenes/probes.js --tour slide --set toneMapping=legacy
bin/threefold compare scenes/probes.js --tour slide --max 0.003 --max-changed 0.001
```

### Evaluate real-time ray tracing

**Proposed first use case.** Compare the fjord's reflection panorama with
reflections traced against scene triangles. Hold the seed, camera path and
resolution fixed. Check whether trees outside the camera view appear in the
water and whether a moving object and a changing light update its reflection.

For each target, verify what the Defold backend can run. Measure the time
and memory needed to build and update the ray acceleration structure, then
record frame times with reflections enabled and disabled. Compare matching
frames for missing objects, flicker and noise.

**Done when** the measurements and images justify a decision for each
target. Keep the panorama available on devices where tracing is unsupported
or exceeds the game's frame or memory budget.
