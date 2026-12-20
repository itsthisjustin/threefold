# GPU instancing

Use a `THREE.InstancedMesh` for repeated geometry such as trees, bolts or
seats. ThreeFold can store the shape once, let Defold cull individual copies
in each camera and shadow pass, and expose each copy to TypeScript.

Start with the [five bars](../scenes/instances.js) or the
[editable example](../scenes/instance_controls.js).

## Choose a representation

For separately authored `THREE.Mesh` objects, see [automatic sharing](#automatic-sharing).
For a `THREE.InstancedMesh`, set `userData.threefold.instances` on the mesh itself.

| Setting | Use it when | Compiler behavior |
| --- | --- | --- |
| `'auto'` (default) | You want to share repeated geometry. | Uses an indexed Model for compatible sets of two or more. Reports a reason for each fallback. |
| `'expanded'` | A fixed field is usually fully visible and per-object work costs more than storage. | Bakes transforms and tints into ordinary vertices, or repeats the attributes a translated shader needs. |
| `'dynamic'` | Gameplay edits individual copies. | Requires an explicit stable `id` and at least one compatible copy. Incompatible inputs fail validation. |
| `'pool'` | A changing number of effects or props share one shape. | Requires a compatible named set. All slots start hidden. Acquire and release handles from TypeScript. |

```js
import * as THREE from 'three';

const seats = new THREE.InstancedMesh(
  new THREE.BoxGeometry(0.48, 0.08, 0.4),
  new THREE.MeshStandardMaterial({ roughness: 0.7 }),
  24,
);
seats.userData.threefold = { id: 'seats', instances: 'dynamic' };
for (let i = 0; i < seats.count; i++) {
  seats.setMatrixAt(i, new THREE.Matrix4().makeTranslation(
    0.6 * (i % 8 - 3.5), 0.44, Math.floor(i / 8),
  ));
  seats.setColorAt(i, new THREE.Color(i % 2 ? 0xe7b66d : 0x47a0a7));
}
root.add(seats);
```

The shared path accepts the supported subset of opaque `MeshStandardMaterial`
and `MeshPhysicalMaterial` with one material slot. Indexed and unindexed
triangles work. A shared shape must fit in one 16-bit primitive with at
most 65,535 vertices. Transforms must decompose into translation, rotation
and positive scale. Copies can have different scales along each axis.
Keep scale uniform on the mesh and its parent motion groups.
The Model needs nonzero normals and vertex colors in the glTF range [0, 1]
when vertex colors are enabled. Inspect the decision before requiring
dynamic edits.

The compiler calculates `world` and `box` UVs once for an InstancedMesh.
When converting individual meshes, compare their final UVs as well as
their positions, normals, material, shadow behavior, motion group and zone.
Group copies with identical results and use `uv: 'keep'` for precomputed UVs.
Keep separately projected meshes where UVs differ.

Use `inspect` for transparency, multiple material slots, partial draw ranges
or groups, deformed geometry, custom blending or depth materials, displacement
maps, viewmodels, auxiliary pass scenes and per-copy baked ambient occlusion.
The compiler keeps these on the existing expansion path. Existing limitations
still apply, including base-shape rendering of morph targets on InstancedMesh.
A translated ShaderMaterial uses `expanded-shader` to preserve
`instanceMatrix`, `instanceColor`, custom attributes and `gl_InstanceID`.

A scene-wide AO bake expands sets to store per-vertex shading. For
[interior AO](components.md#interior-contact-shadows), the compiler checks
each static copy against each volume extended by the ray radius. One
intersection expands the whole set. Other sets remain eligible. The CLI
passes these options automatically. In a custom pipeline use
`compile(ir, { bakedAO: ao })` before the bake.

## Automatic sharing

Write a loop that places ordinary meshes with the same material. ThreeFold
recognizes shared geometry and separate geometries with identical normalized
attributes, indices and groups. It keeps each object's collision and source id.
The [pine forest](../scenes/pines.js) contains 234 trunks and 702 crowns.
Two shared shapes reduce stored vertices from 65,724 to 1,235 for the whole
scene. Both versions draw 21,908 triangles in six batches before culling.

```sh
bin/threefold inspect scenes/pines.js --json
bin/threefold inspect scenes/pines.js --set merged=true --json
bin/threefold verify-geometry scenes/pines.js
```

The default considers complete static world batches with at least eight
copies and 4,096 triangles. The copies must agree on zone, material and
shadow casting. The threshold avoids adding a game object per copy to
small batches. The usual Model compatibility checks still apply.

Set `group.userData.threefold = { autoInstance: true }` to consider smaller
sets of two or more, including subsets of a material batch and copies
within a moving group. This may add draws. Set `autoInstance: false` to
keep merged geometry, for example when editing a mesh buffer. Descendants
inherit the setting and can override it. Factories keep their own meshes.
Explicit `InstancedMesh` sets use their own `instances` setting.

In `inspect --json`, look for `source: 'meshes'` under `instancing`. The
first mesh id identifies the set and `savedVertices` counts avoided vertex
records. Entries that stay merged include a reason. For stable editable
indices, author an explicit dynamic set.

## Edit individual copies

Import the controls from `threefold/runtime` in a [scene script](scripting.md)
or in a custom TypeScript `main`. The standard host presents edits each frame.
A custom loop calls [`present(self)`](components.md#controlling-the-camera-and-spotlight)
after updating the scene.

```ts
import {
  defineScript, getInstanceCount, getInstance,
  setInstanceTransform, setInstanceColor, setInstanceVisible,
} from 'threefold/runtime';

export default defineScript({
  init() {
    const last = getInstanceCount('seats') - 1;
    const p = getInstance('seats', last).position;
    setInstanceTransform('seats', last, {
      position: vmath.vector3(p.x, p.y + 0.15, p.z),
      rotation: vmath.quat_rotation_y(math.pi / 4),
    });
    setInstanceColor('seats', last, [1, 0.4, 0.15]);
    setInstanceVisible('seats', 0, false);
  },
});
```

- Indices are zero-based and follow the authored order, including hidden
  copies. The count is fixed. Both getters work on Model sets. All three
  setters require `'dynamic'`.
- `getInstance` returns a snapshot with local `position`, `rotation`, `scale`,
  `color` and effective `visible`. Pass any subset of the three transform
  fields to the setter. Rotation is a unit quaternion. Use positive scales
  and hide a copy with the visibility setter.
- Color is an sRGB multiplier with three values in [0, 1]. White is neutral.
  With vertex colors enabled the two tints multiply in linear space.
  Vertex alpha is preserved.
- `setEnabled` toggles the owning game object and its Models. Re-enabling
  the owner preserves individually hidden copies. Reset restores authored
  transforms, visibility and colors before script initialization.
- Edits affect rendering, including shadows. Collision, interaction bounds,
  light grids and automatic sun framing come from the authored scene.
  Author collision separately for moving objects and allow room for motion
  in the [sun shadow volume](authoring.md#lighting-and-light-probes).

## Reuse pool slots

Set `instances: 'pool'` and a stable `id` on a `THREE.InstancedMesh`.
The initial count is its capacity. An empty pool draws no copies. Use
this for sparks, pickups with separate game logic and other visual effects.
For individual scripts, collision or pick targets, [spawn objects](spawning.md).

```ts
import { acquireInstance, updateInstance, releaseInstance } from 'threefold/runtime';

const spark = acquireInstance('sparks', {
  position: vmath.vector3(1, 2, 3), color: [1, .7, .25],
});
if (spark) {
  updateInstance(spark, { scale: vmath.vector3(.2, .2, .2) });
  // When the effect ends
  releaseInstance(spark);
}
```

Acquisition returns `undefined` at capacity. Keep the actual handle. Its
`id` and `index` let you inspect the slot with `getInstance`. Releasing it
hides the Model and restores the authored pose and tint. Released slots
are reused first. A release or reset invalidates old handles, so a late
callback cannot change a new occupant. Indexed setters require `'dynamic'`.

Run `bin/threefold tour scenes/instance_pool.js --tour reuse` to see the
[pool script](../scenes/scripts/pool.ts) fill, release and reuse a slot.

## Verify the output

```sh
bin/threefold inspect scenes/instance_field.js --set count=1000 --json
bin/threefold inspect scenes/instance_field.js --set count=1000 --set mode=expanded --json
bin/threefold verify-geometry scenes/instance_field.js --set count=10000
bin/threefold validate scenes/instance_controls.js --json
bin/threefold tour scenes/instance_controls.js --tour edit --target native
bin/threefold tour scenes/instance_controls.js --tour edit --target defold
bin/threefold compare scenes/instances.js --views palette
node tools/instancing/verify.mjs
node tools/instancing/verify.mjs --webgl-metal  # macOS
```

The `instancing` array in JSON output from `validate`, `inspect`, `compile`
and `build`, and in `generated/<id>/compile.json`, lists the set ID,
`requested` mode, count, color flag and representation. For `model`, check
`batch`, `sharedVertices`, `indices` and `dynamic`. For `expanded-static` or
`expanded-shader`, check `reason`. `stats.vertices` counts stored batch
vertices, while `stats.triangles` includes all copies. `model_instances`
counts Defold Model components. `model_batches` counts shared sets.
`stats.draw_calls` estimates draws before culling and extra passes.

The compiler keeps one indexed GLB per distinct shape, with materials and
textures bound through Defold Models. Each copy is a child game object with
a local transform. It shares the [instanced material](https://defold.com/manuals/material/#instancing)
and supplies its tint as an instance attribute. The SDK sizes the Model
and collection pools for preview and standalone builds. `verify-geometry`
checks shared streams and indices, the ordered world transforms and tints,
and the generated GLB and ordinary buffer contents.

Tour assertions request only the selected copies. They run on Defold HTML5
and native builds. For example, after the first edit in the reference tour
the middle bar is twice as tall and the next bar is hidden.

```js
{ assert: { instances: { bars: {
  2: { position: [0, 1, 0], scale: [1, 2, 1], color: [1, 0.25, 0.65] },
  3: { visible: false },
} } } }
```

The material verification tool builds five games. It compares the front
and back of double-sided cutout panels, including a transformed texture,
vertex tints, a second UV channel, local lighting and shadows. A custom
entry edits copies before first presentation, exercises invalid inputs,
restores the copies and compares against the standard host. Another pair
of builds changes the sun, ambient light, background and fog at runtime
and checks the resulting dusk images.

## Custom Defold collections

A project that owns its own collection, Model factories and renderer can
use the same geometry writer. The [component API](components.md) also
provides a way to pair each regular draw with a separate instanced draw.

```js
import { bakeColorBuffer, colorBufferGLB, withInstancePasses } from 'threefold/components';

const { streams } = bakeColorBuffer(prop);
const glb = colorBufferGLB(streams);
const program = withInstancePasses(renderSource, {
  tag: 'model',
  instanceTag: 'model_instances',
  overrides: { sun: 'sun_instances', thumbnail: false },
});
```

- Write `glb` as a shared mesh resource for a Defold Model. Bind its
  material slot `surface` to a local-space material tagged
  `model_instances`. Its vertex program reads `in highp mat4 mtx_world`.
  Use the same contract in the shadow vertex program. Defold batches
  compatible copies of this Model.
- `colorBufferGLB` accepts the triangle streams from `bakeColorBuffer`.
  It indexes positions, normals, RGBA and optional `texcoord0` together.
  Equal positions with different paint or UVs stay separate. For custom
  materials with RGB above one, pass `{ rgbScale: 2 }` to divide RGB by two
  and restore it with `2.0 * color.rgb` in each shader. Alpha stays intact.
  Each encoded channel must fit [0, 1].
- Write `program` to a separate render script and reference it from the
  collection's render resource. Keep the existing material declarations
  and declare the paired overrides there too. The helper scopes a local
  `render` table to the supplied source. Draws of the single-tag predicate
  `model` forward the same arguments, including frustum and constants,
  to its partner. Other predicates are unchanged. Set up the predicates
  and switch overrides in this source so the helper can observe them.
- Map every override used with the paired predicate to its instanced
  material name, or use `false` to skip the extra draw in that pass.
  An unmapped override raises an error. The engine restores the original
  override before continuing. Metal requires matching vertex attributes
  even when a shader branch would skip a missing attribute at runtime.
- Size the collection and Model pools in the owning project. A Model
  has its own bounds. Review visibility at the frustum edge if the old
  Mesh used padded bounds for wind or displacement. Keep a Mesh for
  systems that replace its vertex buffer directly. The per-copy script
  API above addresses sets generated by the scene compiler.

## Reproduce the measurements

From the SDK root, use the unlit probe to check one shared indexed draw,
then run the production shaders and the shadow pass in separate builds.

```sh
node tools/test-instancing.mjs 1000
node tools/benchmark-instancing.mjs --target native --metal --motion --repeat 3 1000 10000
node tools/benchmark-instancing.mjs --target native --metal --detail --repeat 3 1000 10000
node tools/benchmark-instancing.mjs --target native --metal --repeat 2 1 5 100
node tools/benchmark-instancing.mjs --target html5 1 5 100 1000 10000
node tools/benchmark-instancing.mjs --target html5 --webgl-metal --repeat 3 1000 10000
```

Results go to `artifacts/instancing/`. The Metal trace requires Apple
Silicon and Xcode's debugger. It runs in a separate process from timing.
WebGL captures the vertex and instance counts and compares both images
at the same resolution. At one copy the comparison explicitly requests
a dynamic Model. Automatic selection would expand that case.

The default HTML5 run uses SwiftShader for reproducible software rendering.
On macOS, `--webgl-metal` requests Chromium's ANGLE Metal renderer, checks
the reported adapter and writes separate `html5-metal-*.json` files. Each
report includes per-run timings, draw arguments and pixel differences.

For the interactive three-phase test, run the following from the SDK root.

```sh
cd tools/instancing
../../bin/threefold build --target native --variant debug --entry game
```

The interactive build includes both representations of 1,000 tinted
hexagonal columns. It displays expanded, shared and animated phases.
The animated phase changes every copy's scale each frame. Both sets
remain loaded, so use the separate builds above for memory comparisons.

## What changed in the benchmark

### Automatic sharing of ordinary meshes

```sh
node tools/benchmark-instancing.mjs --meshes --target both --webgl-metal --repeat 3 1000 10000
```

The single-material field uses ordinary `THREE.Mesh` boxes. On an Apple
M4 Pro, three native launches per version at 10,000 copies gave these
medians after 100 warmup frames and 600 measured updates per launch.
Resource sizes are before archive compression.

| Representation | Compiled geometry | Total resources | Resident memory | Median interval | 95th percentile |
| --- | ---: | ---: | ---: | ---: | ---: |
| Merged | 21,600,112 B | 22,050,098 B | 184.8 MiB | 2.20 ms | 13.30 ms |
| Automatically shared | 1,837 B | 1,623,511 B | 127.1 MiB | 2.05 ms | 14.88 ms |

Storage and memory fell. The longer 95th percentile shows why the game
still needs a frame-time check. WebGL 2 on Metal averaged about 16.67 ms
on both paths. The close camera submitted 747 shared copies, with all
10,000 in the shadow pass. Neither camera had a pixel over the 10% RGB
difference threshold compared with merged geometry.

### Explicit InstancedMesh with individual tints

The field already fits in one expanded draw per pass. On an Apple M4 Pro
with Defold 1.14.2 the main benefit was storage. At 10,000 boxes the
compiled geometry shrank from 21,600,112 bytes to 1,837 bytes. The complete
native resource set, including the new game objects, fell from 22,038,159
to 1,857,966 bytes before archive compression. With the close camera, the
main draw submitted 747 copies while the sun draw still submitted 10,000.
One draw in each pass was enough on both Metal and WebGL 2.

The table shows medians across three launches per variant on macOS.
Each native debug build requested uncapped presentation, warmed up for
100 frames and sampled 600 update intervals on the full field. The moving
case writes a new scale for every copy on every frame.

| Boxes | Rendering | Median interval (ms) | 95th percentile (ms) | Resident memory (MiB) |
| ---: | --- | ---: | ---: | ---: |
| 1,000 | Expanded | 1.94 | 13.26 | 282.2 |
| 1,000 | Shared | 2.29 | 14.06 | 277.6 |
| 1,000 | Shared, moving | 2.61 | 5.30 | 278.8 |
| 10,000 | Expanded | 3.32 | 11.19 | 367.7 |
| 10,000 | Shared | 3.23 | 13.42 | 318.5 |
| 10,000 | Shared, moving | 7.14 | 24.40 | 324.8 |

Hardware WebGL 2 averaged 16.67 ms for the same static fields on both paths
after 40 warmup frames and 180 timed frames per launch. A physical iPhone
running the three-phase test with 1,000 tinted columns held about 60 fps
in all phases. Frame pacing limits what either result says about headroom.
The software browser renderer took longer with shared Models. Compare
the actual game on the target device before choosing a representation.

Frame intervals include engine work and presentation. The native tool
checks draw arguments in a separate trace outside the timed sample.
[Defold's memory counter](https://defold.com/ref/profiler-lua/#profiler.get_memory_usage)
reports resident memory on macOS and allocated heap bytes on HTML5.
Neither number measures GPU memory. For static scenery, keep the expanded
option available when per-copy processing dominates. For animated scenery,
update only the copies that changed.
