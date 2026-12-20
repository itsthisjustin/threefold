# TypeScript game and GUI components

## Callback names

Use the names for the code that will call your TypeScript. The greenhouse and the five starters use the scene host. Bellwether’s full game supplies its own main component.

| Action | Scene object with `defineScript` | Custom main component |
| --- | --- | --- |
| Initialize and update | `init`, `update` on the default object | Named exports `init`, `update` |
| Read player input | `onInput` | `on_input` after acquiring input focus |
| Receive engine messages | `onDefoldMessage` with a relay | `on_message` |
| Receive `send()` calls | `onMessage` | Provide your own dispatch |
| React to window changes | [`onWindow`](scripting.md#window-events) | Register `window.set_listener` in `init` |

`threefold validate <scene>` checks attached scripts. `threefold build` also checks your configured component entries. Common name mix-ups such as `on_input` on a scene object and `fixedUpdate` in a component produce warnings. A warning leaves the name unchanged. Rename it and exercise it in a tour. Helper modules can export their own names.

## Building a game

Run `npm run build` in a quickstart, or run `threefold build` in a game directory containing `threefold.config.ts`. The smallest configuration uses the standard player and object script dispatch when the scene declares them.

```ts
export default {
  title: 'Workshop',
  scene: 'scenes/main.js',
}
```

The default release goes to `dist/current` for the native host. Use `npm run build -- --target html5` for `dist/html5`. ThreeFold generates the Defold project in `.build/project`. Keep source files outside these directories. Use `--output` for a separate directory inside the game. ThreeFold replaces only managed bundles after a successful build. Use `--json` for automation. Passing a scene directly to `threefold build <scene>` still builds the individual HTML5 preview.

For a custom game loop like Bellwether’s, use named TypeScript callbacks such as `init` and `update`. Entry paths resolve under `scripts` (default `game/`). Asset paths resolve from the project root. This example assumes the listed files exist.

```ts
export default {
  title: 'Workshop',
  scene: 'content/workshop.ts',
  main: 'main.ts',
  hud: {
    script: 'hud.ts',
    fonts: { body: { file: 'assets/body.ttf', size: 32 } },
    atlases: { icons: { gear: 'assets/gear.png' } },
  },
  sounds: { motor: { file: 'assets/motor.wav', loop: true } },
  data: { settings: { speed: 4 } },
  bindings: { keys: { SPACE: 'jump' }, mouse: { LEFT: 'use' } },
  effects: { scale: 1.125, bloom: 0.19 },
  debug: { main: 'replay.ts' },
}
```

- A custom `main` owns the lifecycle and input. Remove the scene player and bound object scripts before selecting it. An optional HUD also works with the standard host. Create GUI nodes in the HUD callbacks. Atlas images can also be PNG buffers generated at build time.
- To include additional glyphs in a HUD font, set `extraCharacters` on that font, for example `{ file: 'assets/body.ttf', size: 32, extraCharacters: 'ñé' }`. Supply a font containing the requested glyphs.

- Use the [camera and spotlight API](#controlling-the-camera-and-spotlight) for scripted views and dynamic lighting. A custom entry calls `present(self)` each frame.
- ThreeFold generates the boot collection, GUI resources, sound components, data modules and bindings. Use `notices` for a directory of credits, `shadowSize` for the shadow map and `limits` for project budgets.
- For a memory-constrained target, set `limits: { textureSize: 256 }` to cap the longest edge of ordinary world textures during the Defold build. Choose a positive power of two. Omitting the limit preserves the original profile. This leaves source files, GUI atlases, fonts, morph data, environment maps and textures used by translated shaders alone. Use a separate build configuration for each target that needs different texture quality.
- For a custom main, `--variant debug` can select a replay entry in `debug.main`, a TypeScript GUI entry in `debug.hud`, and test modules in `debug.fixtures`. The debug GUI keeps the project's fonts and atlases, so it can check real text measurements. To debug the playable game, use [`--variant debug --entry game`](cli.md#debug-a-standalone-game). This keeps the original main and HUD and skips the fixtures. Release builds always use the original entries.
- Debug exports include `.build/project/.threefold-debug.json`. This editor file maps generated Lua statements to TypeScript gameplay lines for component modules and bundled scene scripts. Each record lists project-relative paths and pairs of one-based line numbers, generated line first. The file contains no source text. The SDK writes it outside the bundle and omits it in release exports. A Three.js scene constructor runs during compilation, so the Defold debugger cannot break inside it.
- For expensive custom-host scenes, set `sceneInputs: ['content']` to cache geometry. Include every file or directory affecting the scene and record environment-dependent options in `sceneVariant`. Use `--force` to regenerate. Gameplay and project assets rebuild each time.

## Controlling the camera and spotlight

Scene scripts and project lifecycle components can import `setCamera` and `setSpotlight` from `threefold/runtime`. Neither requires a first-person controller. The standard scene host presents changes automatically. In a custom `main`, call `present(self)` once after updating the view.

```ts
// game/main.ts with a custom entry
import { setCamera, setSpotlight, present } from 'threefold/runtime'

export function update(self: object) {
  const eye = vmath.vector3(1, 1, 3)
  setCamera({ eye, target: vmath.vector3(0, 0, 0), fov: math.rad(45), exposure: 1.25 })
  setSpotlight({
    position: eye, direction: vmath.vector3(-1, -1, -3),
    intensity: 15, angle: 24, range: 10, shadow: true, bounce: 0.3,
  })
  present(self)
}
```

Camera positions, `near` and `far` use metres. Set a vertical `fov` in radians for perspective or `ortho` to the vertical span in metres for orthographic projection. Exposure multiplies linear light before tone mapping on standard lit materials and defaults to 1. Use `setCamera()` to release the camera. A tour view takes precedence until released.

The renderer supports one dynamic spotlight in addition to the authored light grid. Its half-angle uses degrees. Optional fields include `color` (RGB triple), `penumbra` (0–1) and `softRadius`. Bounce requires shadows. Calling `setSpotlight()` clears this light. For ordinary named scene lights use `setLight` in a scene script.

Run `node tools/test-minimal.mjs` in the SDK to build two HTML5 games, check their bundled dependencies and verify the rendered frames with and without grading.

## Responsive layouts

By default the HTML5 canvas fits the window at 16∶9 and uses Defold’s built-in dark theme around the game. To make it fill the window, export `display` from a scene. A `display` block in `threefold.config.ts` takes precedence for standalone project builds. `threefold play` and `tour` read the scene export. The following settings are used in [After Hours](starters.md#after-hours).

```js
export const display = {
  html5ScaleMode: 'stretch',
  highDpi: true,
  maxPixelRatio: 2,
};
```

- Set `fitCamera: true` for a game with fixed framing, like Last Stop. The main camera and viewmodel keep the full logical picture visible. Wider windows show more world at the sides. Narrower ones show more above and below. Extend scenery past the screen edges. Leave this setting off for a camera that already adjusts its own field of view.
- In this mode, scene scripts receive mouse and touch positions and deltas in the fitted 1280 × 720 frame. Taps outside it can be negative or larger than the logical size. For `pickingFrame` use `1280 / 720` and normalize using that frame. Raw screen coordinates and standalone Defold component input stay unchanged. Injected tour actions already use logical coordinates.
- `html5ScaleMode` accepts `fit`, `downscale_fit` and `stretch`. The first two preserve the canvas aspect ratio. The second scales down only. With `stretch`, the Defold renderer uses the new aspect ratio for the projection. Your script controls the field of view and the positions of labels and other game objects.
- `highDpi` enables high-resolution drawing. `maxPixelRatio` caps the HTML5 pixel ratio when high DPI is on. These map to [Defold project settings](https://defold.com/manuals/project-settings/#scale-mode).
- In TypeScript, read `const [width, height] = window.get_size()`. Recompute the camera and controls when the aspect changes. Skip zero-sized windows. Input `x` and `y` still use the logical 1280 × 720 coordinates. Divide by 1280 and 720 to get the normalized point. Correct for aspect when comparing drag distances on different axes.
- After Hours repositions the score and controls in `scenes/scripts/skateHud.ts`, adjusts the chase camera in `skateView.ts` and clears interrupted gestures in `skate.ts`. Run the [phone-sized test](verification.md#testing-a-phone-viewport) to check the result in Defold.

## Camera picking and grid traversal

Both utilities compile only when imported. Use the same eye, target and explicit vertical field of view or orthographic span you pass to `setCamera`. Build one frame per pose or viewport change, including intermediate poses during a camera transition. Coordinates start at the lower left of the active viewport. Remove any letterbox offsets before normalizing.

```ts
import { pickingFrame, screenRay } from 'threefold/stdlib/picking'
import { walkGrid } from 'threefold/stdlib/grid'

export function pick(eye: vmath.vector3, target: vmath.vector3, aspect: number,
    u: number, v: number, solid: (this: void, i: number, j: number, k: number) => boolean) {
  const frame = pickingFrame({eye, target, fov: 69 * Math.PI / 180}, aspect)
  const {origin: p, direction: d} = screenRay(frame, u, v)
  // Two-metre squares centred at even X/Z coordinates. One-metre layers.
  let hit: {i: number, j: number, k: number, metres: number} | undefined
  walkGrid((p.x+1)/2, p.y, (p.z+1)/2, d.x/2, d.y, d.z/2, 110, (i,j,k,enter) => {
    if (solid(i,j,k)) {
      hit = {i,j,k,metres: enter}
      return true
    }
  })
  return hit
}
```

`screenRay` returns a unit direction. Orthographic rays have distinct origins on the eye plane. `projectPoint(frame, point)` returns unclamped `{u,v,depth}` or undefined for points on or behind that plane. Depth is measured along camera forward. Use `screenPoint(frame, u, v, depth)` to reverse the projection with a positive depth in meters. At a shared depth the points lie on a plane facing the camera. Check clipping planes and screen bounds separately. All three functions use the undistorted viewport. For a warped image apply the game's inverse lens mapping first.

`walkGrid` calls the visitor with cell indices and the entry and exit times of each positive-length interval. Scale both position and velocity to cell units to retain distance in metres. A stationary axis uses the cell containing its starting coordinate, rounded down. Edge and corner crossings advance all tied axes together. Return true to stop. The function returns false on exhaustion, nonfinite inputs or a nonpositive limit. For slopes, arches or partially filled cells, test the actual surface within the interval. The game owns occupancy, edits and persistence.

### Integration checks

- After building the sibling Bellwether checkout, run `luajit tools/benchmark-bellwether.lua` from the SDK. Set `BELLWETHER` to override its location. It checks all parking stops and compares hit identities, distances and movement collisions at three opening fractions. It reports median CPU time per ray against the previous search, then counts box tests in a separate pass. Use the same machine and interpreter for comparisons. The check fails on changed results or a loss of the reduction in box tests. This measures spatial queries only. Run `tools/test-bellwether.sh` for the native campaign.
- Run `node tools/test-cozy-picking.mjs` with the built sibling Cozy Railways checkout and LuaJIT. Override the checkout with `COZY_RAILWAYS` and the interpreter with `LUA`. The fixture compiles the game's TypeScript modules as lifecycle components and also bundles the loader and picker through the scene script compiler. It runs thirteen upstream tests covering loaders, tunnels, fittings, shafts, terrain updates and district buffers, and checks the grid across the cab and overhead lens range. It checks full cells during excavation and refill, including occlusion from the adjacent bank. Rounded terrain edges, railway placement and rendering remain outside this test.

## Moving normal maps

On a standard lit mesh with a repeating normal map, set `normal_flow` from a TypeScript component. The first two values offset only the normal map in texture repeats. The third sets the frequency multiplier for a second sample moving diagonally across the first. The fourth controls its strength. Leave the fourth value at zero for one moving sample. All four values default to zero, which keeps the authored map static.

```ts
// Cache the mesh component URL at initialization. Advance the phase in update.
self.phase = ((self.phase || 0) + dt * 0.01) % 1
go.set(self.url, 'normal_flow', vmath.vector4(self.phase, (3 * self.phase) % 1, 2.4, 0.5))
```

The second sample uses offset `(x - y, y + x)`, so wrapping either input at one repeat keeps both layers continuous. Keep the combined slopes small enough for the shader to reconstruct a positive normal Z. Height maps used for bump mapping are unaffected.

### Reflecting nearby objects in shallow water

For a horizontal surface with its bed at world Y = 0, set `water_field` on the mesh to `vmath.vector4(centerX, centerZ, span, maxHeight)` in metres. A zero span disables the effect. When enabled, the shader uses the albedo map as a square distance field and the material color as the water tint. Supply a linear-filtered RGBA8 DataTexture tagged sRGB to preserve the packed bytes during export. With `flipY = false`, columns advance along +X and rows along +Z.

- Red stores horizontal distance to the nearest obstacle divided by four metres, clamped to one.
- Green stores its top Y divided by `maxHeight`.
- Blue blends from cool stone to warm wood. Set alpha to one.

The shader traces against these static footprints for up to 22 metres. A missed ray uses the environment map. The surface can rise and fall without rebuilding the map. This approximation assumes upright obstacles and cannot reflect moving objects or resolve gaps below overhangs.

## Editing mesh and texture resources at runtime

Use `heightfieldVertices(heights, columns, write?)` from `threefold/stdlib/heightfield` with row-major, nonnegative integer heights. Call it without a writer to get the vertex count for the top and exposed sides. It leaves the bottom open. The writer receives `(x, y, z, nx, ny, nz, columnIndex, layer)` per vertex, in triangle order. Positions are in cells, with +Y up. Multiply by the cell size to get metres. A zero count means there is nothing to draw. Hide the mesh until the next edit.

Orchard Line uses that writer twice. Its scene creates a Three.js buffer geometry, then the gameplay script edits the same height data and replaces the mesh buffer. Use `litVertices(count)` for a standard lit ThreeFold mesh. It returns the position, normal and color streams plus `uv`, `uv1` and `ao`. Both UV sets start at zero and AO starts at one. Write sRGB values and linear alpha in the 0–1 range to `color`. Three.js vertex colors supplied at authoring time are linear and the compiler encodes them for the native shader.

Use `coloredVertices(count)` for a matching custom three-stream layout. Import `threefold/stdlib/dynamic` from gameplay TypeScript. The module uses Defold's native buffers. For example, this replaces a triangle in a matching, precompiled mesh buffer.

```ts
import { coloredVertices, replaceMesh } from 'threefold/stdlib/dynamic'

const face = coloredVertices(3)
const xyz = [0,0,0, 0,0,1, 1,0,0]
for (let i = 0; i < 3; i++) {
  for (let c = 0; c < 3; c++) {
    face.position[3*i+c] = xyz[3*i+c]
    face.normal[3*i+c] = c === 1 ? 1 : 0
    face.color[4*i+c] = 0.6
  }
  face.color[4*i+3] = 1
}
replaceMesh('/main/ground.bufferc', face, [0,0,0, 1,0,1])
```

- The streams are fixed-size floats. Use zero-based component indices in TypeScript. Avoid array methods on native streams. For a different layout use `buffer.create` and `buffer.get_stream` directly.
- `copyVertices(dst, offset, src, start, count)` copies whole vertices between matching layouts and returns the next destination offset. Cozy Railways caches rows and rebuilds only dirty rows before uploading the complete mesh. Batch edits before uploading. Game code keeps collision and picking in sync.
- Bounds are local minima followed by maxima and should include shader displacement. Replacing a shared resource affects all its users. For a private copy, use `const id = createMesh('/private.bufferc', face, bounds)` and `go.set(url, 'vertices', id)`. If you pass `true` as the fourth argument, discard the CPU block and streams after creation.
- For an existing rigid mesh use `setMeshBounds(url, bounds, padding)` from `threefold/stdlib/dynamic` once at startup. It sets the AABB on the component’s current vertex buffer. The optional nonnegative padding expands all six sides in local units. Each rigid record in `main.generated.scene` supplies `bounds` for its emitted triangles. A custom main can pass those bounds and the corresponding mesh URL. Skip records without bounds, including skinned and morph geometry. Use enough padding for wind and other shader motion. The render pass must provide a frustum. A material covering the entire world will usually survive the test, so use authoring zones to separate distant scenery.
- `const mask = rgba8(width, height)` allocates four bytes per pixel. Write `mask.pixels[4*(y*width+x)+channel]`, then call `const id = mask.create('/mask.texturec')`. Use `mask.upload(id)` to replace the full image after subsequent edits. Release private resources with `resource.release(id)` when no longer in use.

## What can be converted?

ThreeFold runs the scene builder in Node. That code may import Three.js, read files and generate resources. Only the gameplay modules go through TypeScriptToLua. Both gameplay paths target Lua 5.1 and use Defold APIs.

| Source | What to expect |
| --- | --- |
| Three.js scene builder | Runs at build time. Inspect normalization diagnostics for unsupported material and animation features. |
| TypeScript modules, classes, arrays and maps | Compile through TypeScriptToLua. Test the emitted behavior in Defold. |
| DOM, browser animation loops and Node APIs in gameplay | The host APIs are unavailable in Defold. Supply input and updates through script callbacks. |
| JavaScript `Date` and `JSON` globals | ThreeFold reports TS99001 before writing a new gameplay bundle. Use elapsed time or `os.time`, and check the Defold `json` API for compatible data. |
| Conditions and logical operators | ThreeFold checks for zero, `NaN` and empty strings in addition to Lua's `false` and `nil`. See [conditions and defaults](scripting.md#conditions-and-defaults). |
| Logical assignments | `\|\|=`, `&&=` and `??=` read the variable, field or item once. ThreeFold reports TS99002 for a target that has no writable Lua equivalent. |
| Regular expression literals | TypeScriptToLua rejects them. Lua string patterns use different syntax. |
| Native resources and external modules | Supply source assets and runtime implementations for external modules. A declared type alone cannot supply a runtime implementation. |

The checks cover selected cases. In particular, `any`, ambient declarations, callbacks with misspelled names and sparse arrays can still pass compilation. Component entries bind recognized named exports. A component with only a default export fails to build because it has no named lifecycle callbacks. A project with its own host must wire scene script dispatch if it wants both paths.

For a new game, first compile and run one interaction that spans input, a scene object, HUD state and save/load. Exercise zero, empty strings and missing values. Validate both the HTML5 and native builds before migrating the rest.

## Integrating an existing Defold collection

Run this after staging the Defold project and before bundling with Bob. The source directory contains only game TypeScript and declarations. Keep the output directory separate and rebuild it from clean inputs.

```js
import { buildComponents, dataModule, inputBindings } from 'threefold/components'
import { writeFileSync } from 'node:fs'

const project = '.build/project'
writeFileSync(project + '/items.lua', dataModule({ names: ['Key', 'Radio'] }))
writeFileSync(project + '/input/game.input_binding', inputBindings({
  keys: { E: 'use', LSHIFT: 'run' }, mouse: { LEFT: 'use' },
}))

buildComponents({
  source: 'game',
  declarations: '.build/defold.d.ts',
  project,
  external: ['items'],
  entries: { 'main/game.script': 'main.ts', 'hud.gui_script': 'hud.ts' },
})
```

Reference the resulting components from a game object and GUI resource in the collection. Each entry exports named Defold callbacks. Imports share a module instance within the same Lua context. Include a shared script context in the project configuration when game and GUI share state directly.

When you own the collection and renderer, see [instanced Models in custom collections](instancing.md#custom-defold-collections) for shared geometry and material overrides.

```ts
// game/state.ts
export const model = { score: 0 }

// game/main.ts
import { model } from './state'
export function init() { model.score = 42 }

// game/hud.ts
import { model } from './state'
export function update() {
  gui.set_text(gui.get_node('score'), tostring(model.score))
}
```

The optional `declarations` path writes flat Defold constants for editors. Include this file and `@ts-defold/types` in the game’s TypeScript configuration.

The compiler checks TypeScript against Defold declarations and writes native modules plus callback bindings. Declare externally staged module names in `external` when using `require`. A data module preserves string keys and emits one-based Lua lists. Use this path for plain finite data. An entry that replaces the default host owns initialization, input dispatch, saving and replay. It does not automatically run scene scripts or provide the default tour protocol.

## Outdoor post-processing

Project builds install the screen and render passes when you declare `effects`. Set `ao` and `bloom` to positive gains to enable their passes. Set `bodycam: true` to include the exposure meter and sensor shader. Set `sky: true` to enable the outdoor sky and weather. For example, `effects: { grade: 0.15 }` uses only the finish pass.

### Resolution and thin edges

A project can increase the 3D scene resolution independently of the GUI. For an outdoor game with a 1280 × 720 interface, try these project settings.

```ts
display: { highDpi: true, maxPixelRatio: 2 },
effects: {
  scale: 2, supersampleLimit: 2560 * 1440, antialias: true,
  sky: true, bodycam: true, bodycamFringe: 0, bodycamGrain: 0.25,
},
```

`scale` multiplies each physical window dimension before the camera effects. The optional `supersampleLimit` is a positive integer pixel budget for that enlarged scene. It preserves aspect ratio and stops adding samples when the window itself reaches the budget. This example draws a 2560 × 1440 world at both 720p and 1080p, and uses the native framebuffer at 1440p and above. An explicit scale below one still downsamples.

`antialias` integrates the source texels covered by each output pixel in linear light, including partial coverage of the procedural sky. At near-native resolution, it also smooths stair steps where two adjacent sides of a pixel cross the same depth boundary. Texture patterns on a flat surface and straight edges keep their original coverage. It supports scales from 1 to 2. The GUI is drawn after this pass. The project's `samples` option applies to the window, which has a separate colour buffer from the offscreen world.

`bodycamGrain` and `bodycamFringe` multiply the camera's noise and red/blue separation. Both range from zero to one and default to one. A zero fringe keeps colour channels aligned through the resolve. These controls leave the field of view, exposure and harness motion intact.

### Lamp glow in fog

With the outdoor sky enabled, `shafts` adds vertical cones of illuminated mist at night. Use a fixed `[x, y, z, spread]` for a constant warm glow. For a lamp that moves, dims or changes colour, give the point or spot light a unique ID and reference it in the project config.

```ts
// threefold.config.ts
export default {
  title: 'Streetlight',
  scene: 'street.ts',
  effects: {
    sky: true,
    shafts: [{ light: 'lamp01', spread: 0.39, offset: [0, 0.14, 0] }],
  },
}
```

In `street.ts`, use a dark background such as `export const lighting = { background: [0.12, 0.18, 0.25] }`. The outdoor pass treats a red component below 0.27 as night. With Three.js imported as `THREE` and a [builder](authoring.md) named `b`, add the fixture to your scene.

```ts
const cover = new THREE.MeshStandardMaterial({ color: 0x37342e, roughness: 0.95 })
b.group('fixture', { id: 'fixture', script: './lamp.ts' }, () => {
  b.box(cover, [8, 5.14, -2], 0.26, 0.04, 0.25)
  b.light([8, 5, -2], 0xffcd8a, 16, 7, { id: 'lamp01' })
})
```

The optional offset is in world metres, useful when the glass sits above the point light. The cone stays vertical even for a spot light. Its brightness follows the light's intensity, with 16 candela as the reference. In a scene script, `setLight('lamp01', 0)` extinguishes the glow and the light on the pavement together. An emissive material on the glass itself will still glow. Use a non-emissive cover lit by the lamp, or update its emissive colour separately.

For an occasional dip, use elapsed game time. This example changes the light only during a half-second dip every 18 seconds. Camera movement has no effect on timing.

```ts
// lamp.ts
import { defineScript, setLight } from 'threefold/runtime'

export default defineScript<{}, { time: number, power: number }>({
  init(self) {
    self.state.time = 0
    self.state.power = 16
    setLight('lamp01', 16)
  },
  update(self, dt) {
    self.state.time = (self.state.time + dt) % 18
    const t = self.state.time - 4
    const power = t > 0 && t < 0.5 ? 9 + 7 * Math.cos(t * 4 * Math.PI) : 16
    if (self.state.power === power) return
    self.state.power = power
    setLight('lamp01', power)
  },
})
```

Mist fades smoothly with distance from 16 to 64 metres. Scene depth blocks it behind solid surfaces. This is a screen effect and leaves the light's surface range unchanged. Each linked shaft reads the existing light texture in the finish pass. Limit the list to lamps whose cones need to be visible.

### Existing Defold collections

For a clean staged copy of the SDK renderer, insert the screen instance described in [the pipeline guide](../stdlib/postfx/README.md) in the boot collection. Then call `installPerspective({ project, effects: { scale: 1.125, ao: 1, bloom: 0.19, sky: true, bodycam: true } })` from `threefold/components` once per clean build. This installs only the selected shaders, meter and render passes. Pass `passes: { skinned: false, morph: false }` only when compilation proves those meshes are absent.

The camera can post a `bodycam` message to `@render:`. Its `optics` vector contains enable (0 or 1), roll in radians, and horizontal and vertical shutter travel in screen UV units. The first two components of `sensor` contain time and frame delta in seconds. Zero time freezes grain. Zero delta pauses exposure. The renderer owns `sensor.z`. Set `sensor.w` to a positive shutter time in seconds to reproject the previous camera pose using scene depth. This replaces the manual UV offset for continuous motion. The shutter caps travel during fast turns and discards history on camera cuts, pause and FOV changes. It tracks camera motion only. Moving meshes have no individual velocity buffer.

With `buildComponents`, import `updateHarness` and `Motion` from `threefold/stdlib/bodycam`. Store one `Motion` object per camera. The pose uses metres and yaw in radians, with zero facing −Z and positive yaw turning right. Apply the offsets to the rendered eye while keeping interaction rays and collision on the player.

```ts
import { updateHarness, type Motion } from 'threefold/stdlib/bodycam'

const motion: Motion = {}
function camera(x: number, z: number, eye: number, yaw: number, dt: number, time: number, reduced: boolean) {
  const [active, roll, side, rise, shutter] =
    updateHarness(motion, { x, z, eye, yaw }, dt, true, !reduced)
  msg.post('@render:', 'bodycam', {
    optics: vmath.vector4(active ? 1 : 0, roll, 0, 0),
    sensor: vmath.vector4(reduced ? 0 : time, dt, 0, shutter),
  })
  return vmath.vector3(x + side * Math.cos(yaw), eye + rise, z + side * Math.sin(yaw))
}
```

The exposure meter weights the center of the frame and combines fast and slow responses. The finish pass clips saturated channels. The optional `weather` message takes `weather` (evening, cloud cover, rain, night vision) and `clock` (time, interference, flash enable, reserved) vectors. Verify the result in the native build.

## Full-game acceptance

On Apple Silicon with Defold, Lua and the SDK dependencies installed, run `tools/test-bellwether.sh`. It expects the full sibling checkout at `../bellwether` or the path in `BELLWETHER`. The test rejects handwritten runtime scripts, checks scene contracts, compiles the TypeScript game and HUD, and drives a native replay through both banks, all recoveries, a campaign ending and reset. Replay saves use a separate profile. Set `CONTACT_SHEET=1` for video. The accelerated replay checks behavior and does not measure real-time performance.

## Chest light

Set `player.flashlight` to `{ mount: 'chest', angle: 34, range: 14, intensity: 19, penumbra: 0.68, shadow: true, softRadius: 1.24, bounce: 0.34 }`. The standard player uses F to toggle it. The source stays centered 30 cm below the eye as the player crouches or looks down. Beam pitch follows the camera with a reduced vertical component. The Defold shadow pass uses the same origin and direction as the visible beam. Omit the handheld viewmodel from the scene. Omit `mount` for the original handheld behavior. A named scene light uses its own transform and cannot be combined with the chest mount.

`bounce` ranges from 0 (default) to 1 and requires the built-in shadowed light. Defold samples five locations in the beam depth map to approximate nearby diffuse reflections. A depth-only map cannot recover material tint or every occluder outside the cone. The direct Three.js authoring preview shows only the primary beam.

## Interior contact shadows

A scene can scope its existing AO bake to specific rooms. The quickstart uses this to shade the depot desk.

```js
export const ao = {
  volumes: [{ position: [-3, 1.35, 11], size: [2.3, 2.9, 6] }],
  radius: 0.32, samples: 24, strength: 0.64,
}
```

In a custom build, pass the bake settings to the compiler so it can expand instance sets that could affect a room. Then bake before writing Defold resources.

```js
import { compile, bakeInteriorAO } from 'threefold/compiler'
const compiled = compile(ir, { bakedAO: ao })
const { volumes, ...options } = ao
bakeInteriorAO(compiled, volumes, options)
```

Each volume has `position` (center) and `size` (full extents) in static root coordinates. Options use the same radius, strength, samples and bias as the scene AO bake. The result reports `vertices` and `shaded`. Opaque static triangles just outside the box can cast contact shadows inside it. Moving and transparent meshes are excluded. Pair this with `bakeProbes` for indirect color. Large triangles need extra subdivisions or a texture for fine contact detail.
