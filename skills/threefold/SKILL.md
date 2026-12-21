---
name: threefold
description: Build and verify ThreeFold games with Three.js scenes, TypeScript gameplay and Defold. Use for scaffolding, assets, scripts, tours and platform builds, including native iOS builds for iPhone and iPad.
---

# ThreeFold

ThreeFold compiles **Three.js** worlds (geometry, PBR materials, lights, light probes, glTF, animations, rigs, skinning, morph targets, sound, viewmodels) and **TypeScript gameplay scripts** into native **Defold** resources, then verifies them headlessly from the command line (HTML5 + native desktop builds, browser vs Defold visual diffs, scripted gameplay tours, and deterministic input replays).

Three.js, Node, and TypeScript are development tools only. Nothing from them runs in the shipped game except the Lua compiled from your scripts.

## Choose the shipping platform before building

Use the destination the user requested. Clarify it if the choice affects delivery and is unclear. ThreeFold's two CLI build targets are shortcuts. Defold can package the exported project for additional platforms.

- **Host desktop** — run `threefold build --target native` from the game root.
- **Browser** — run `threefold build --target html5`. A web tour (`--target defold`) proves browser behavior only.
- **iPhone or iPad** — run `threefold build --project-only` and package `.build/project` with Bob. Use `arm64_sim-ios` for Simulator or `arm64-ios` for a physical device. Follow [Native iOS](#native-ios) to check the bundle and launch it on the requested target. A simulator launch proves only the simulator build.
- **Other Defold platforms** — run `threefold build --project-only`, then use the target's Defold toolchain and verify on that target.

If native packaging or launch is blocked, report the failed step, the specific blocker and what remains unverified. Get explicit approval before substituting a WebView or any HTML5 wrapper.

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

## Finding the CLI

Prefer the project’s local `node_modules/.bin/threefold` when present. Otherwise use `threefold` on PATH. For SDK development use `bin/threefold` inside the source repository. If asked to install the CLI, use the [install prompt](https://threefold.build/install.txt) or the [manual instructions](https://threefold.build/docs.html#sdk-setup).

For version checks use `threefold update --check --json` with CLI 0.1.2 or later. Only update when asked. Use `threefold update --project` inside a game to sync its CLI, SDK and npm lockfile or use `threefold update --global` for the standalone install. Preserve linked SDKs and custom pins.

Use `--json` with commands such as `validate`, `inspect`, and `tour`. Help and preview messages are text.

Exit codes: `0` ok, `1` invalid or failed, `2` usage error, `3` build or capture failed, `4` environment problem (run `threefold doctor`).

## Starting a new project

To scaffold a standalone game project outside the ThreeFold repo:

```bash
threefold list quickstarts --json
threefold list generators
threefold init my-game  # Bellwether by default. Add --quickstart skate --set seed=17 to customize.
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
- `threefold list generators` and `threefold studio deck` for seeded scene authoring. Use `threefold studio scenes/main.js` in a project. Import `threefold/generators/<name>` in the Three.js scene, never in runtime scripts. Studio previews art. Verify gameplay in Defold.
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

A scene or asset file default-exports `(params) => THREE.Object3D` (or an `Object3D`), and may export `id`, `description`, `params`, `views`, `player`, `lighting`, `tours`, `animations`, `autoplay`, `stage`, `passes`, `bindings`, `display` and `saveKey`.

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

### Repeated and spawned objects

- ThreeFold automatically shares large static batches of ordinary meshes with identical geometry, material, zone and shadow settings. `autoInstance: false` keeps a subtree merged. `autoInstance: true` also considers smaller sets. Check `threefold inspect <scene> --json` and `threefold verify-geometry <scene>`.
- On a named `THREE.InstancedMesh` use `instances: 'dynamic'` for indexed transform, tint and visibility edits. Use `instances: 'pool'` for hidden slots. `acquireInstance(id, edit)` returns a handle or `undefined` when full. Use `updateInstance(handle, edit)` and `releaseInstance(handle)`. Reset invalidates handles.
- For scripts, collision and picking, give a rigid object an explicit `id` and `spawnable: { capacity: 24 }`. Use `spawnObject(templateId, id, options)`, `cloneObject(source, id, options)`, `reparentObject(copy, parentId?)` and `destroyObject(copy)` from `threefold/runtime` in scene scripts. The authored template stays in the scene. Copies have fresh state and are removed on reset. Test in Defold.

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
import { defineScript, emit, save, setLight } from 'threefold/runtime';

export default defineScript<{ light: string; intensity: number }, { on: boolean }>({
  persist: ['on'],
  init(self) {
    self.state.on = false;
    setLight(self.props.light, 0);
  },
  onLoad(self) {
    setLight(self.props.light, self.state.on ? self.props.intensity : 0);
  },
  onUse(self) {
    self.state.on = !self.state.on;
    save();
    setLight(self.props.light, self.state.on ? self.props.intensity : 0);
    emit(self, self.state.on ? 'lamp_on' : 'lamp_off');
    return self.state.on ? 'on' : 'off';
  },
});
```

- Give a scripted object a stable `id`, even when it is the returned root. For a saved lamp, set `persistent: true` on the object. Declare `persist` in its script, call `save()` after a change and rebuild visuals in `onLoad`. The scene ID names the save file by default. Use `export const saveKey = ({seed}) => 'stage_' + seed` to keep separate runs for generated levels. Test a reload with `threefold tour starter.railway --tour persistence`.
- **Hooks:** `init`, `onLoad`, `update(self, dt)`, `onAnimation(self, event)`, `onUse`, `onMessage(self, message, data, from)`, `onInput(self, actionId, action)`, `onInputFocus(self, active)`, `onWindow(self, event, data)` and `onDefoldMessage(self, messageId, message)`.
- Filter `onAnimation` by `event.clip`. Read `event.event` when `event.type === 'animation_event'`. A non-looping clip emits `animation_finished` at its natural end. Seeking or stopping emits neither. The `railway` quickstart scores a delivery using a clip marker.
- **Runtime API:** `defineScript`, `emit`, `save`, `object`, `objects`, `send`, `captureInput`, `inputFocus`, `setEnabled`, `playerClearance`, `clock`, `setLight`, `getLight`, `setUniform`, `setCamera`, `setSpotlight`, `setMorph`, `getMorph`, `playAnimation`, `stopAnimation`, `seekAnimation`, `animationTime`, `playSound`, `setSoundVolume`, `pauseSound`, `stopSound`, `meshes`, `player`, `pick`, `rayHits`, `useObject`, `aimPoint`, `publishPlayer`, `setFlashlight`, `flashlight`.
- Scene scripts use `onInput` and `onWindow`. Custom component entries export `on_input` by name and can register `window.set_listener` in `init`. Resolve callback warnings before testing gameplay.
- **Standard scripts (`threefold:<name>`):** `player`, `hinge`, `slider`, `collectible`, `switch`, `button`, `inspectable`.
- **Standard modules (`threefold/stdlib/<name>`):** `inventory`, `lock`, `moving`, `clearance`, `grid-ray`, `arc-length`, `stick`, `flashlight`, `picking`, `heightfield`, `atlas`, `pointer`, `dynamic`.
- **Opt-in post-processing (`effects` in `threefold.config.ts`):** `scale`, `ambient_scale`, `radius`, `ao`, `bloom`, `grade`, `blur`, `sky: boolean`, `bodycam: boolean` (only enabled passes and samplers are installed).
- Scripts may import other local `.ts` files, not npm packages. Scripts run only in Defold (not the browser preview).

### Starter references

The SDK checkout includes `docs/starters.md` and `npm run arcade`. After a build, run `npm run arcade:check` for controls and `npm run arcade:tours` for the gameplay walkthroughs. Use `threefold list quickstarts --json` for the installed options. Run `threefold play starter.railway` to try one. Each game pairs scene code and TypeScript gameplay.

- Extend the default script from `threefold/stdlib/player` with `moveLocal(right, forward)` each update, `turn(yaw, pitch)` in radians and `use(self, direction)` for a world-space ray from the eye. Bellwether’s `scripts/depot.ts` adds a touch stick and tap picking. Run its `touch` tour to complete an assignment by touch.
- Bellwether uses `gen.dispatch` and `captureInput(self)` for inspection. Release with `captureInput()`. Clear held keys in `onInputFocus(self, active)` when focus is lost. Tours can assert `inputFocus` by ID or `false`.
- Orchard Line uses `gen.railway`, `polyline` from `arc-length`, `picking` and `heightfieldVertices` with `litVertices` to edit terrain.
- Pixel Vale uses `gen.sprites` and `setFrame` from `threefold/stdlib/atlas`. Last Stop uses `gen.street` with `segmentBox`, `separateCircle` and `boxDetour` from `clearance`.
- Set `export const display = { html5ScaleMode: 'stretch', highDpi: true, maxPixelRatio: 2 }` for a responsive scene. Read `window.get_size()` in TypeScript and reposition labels with `screenPoint(frame, u, v, depth)` from `threefold/stdlib/picking`. Try `threefold tour starter.skate --tour fingerboard --viewport 390x844` in the SDK checkout. Use `--viewport` on HTML5 tours and `record --drive`.
- For wheel input, bind `WHEEL_UP` and `WHEEL_DOWN` in `mouse`. Test with `input: { wheel: 'up' }` or `'down'`.
- After Hours uses `gen.deck` and `gen.skyline`. Scene `bindings` replace the defaults. Keys, gamepad, mouse and touch can each map to named actions. Use `pointerInput()` from `threefold/stdlib/pointer` to combine the bound mouse and touch actions. Call `push(action)` from `onInput` and `read()` once per update.

- For first-person mouse look, create one `mouseCapture()` from `threefold/stdlib/pointer` per window. Use `capture.set(enabled)` and call `capture.accept(pressed)` only for mouse input after `pointerInput` has excluded touch. Release with `capture.set(false)` on focus loss and shutdown. Browsers need a fresh click to capture.
- For adaptive prompts, use `inputMethod()` from `threefold/stdlib/input`. Feed every action with `push(action)`, read once per update and call `reset()` when a controller disconnects. The method returns `keys`, `touch` or `controller`. Touch wins over a mirrored click.
- For controller axes, use `stickInput` from `threefold/stdlib/stick`. Push directional actions and read once in `update`. Bind `DISCONNECTED` to clear held controls when no release arrives.

## Tours & verification

Export `tours = { name: [ ...steps ] }` from a scene. For parameterized layouts use `export const tours = { name(params) { return [ /* steps */ ]; } }`. Each tour runs in a fresh game.

Use `input.hold` with either `seconds` or `until`. In `input.until`, `until` and `assert`, stop at `player: { near: [x, y, z], within: 0.3 }` or set `x_min`, `x_max`, `z_min` and `z_max`. For a tap, use `{ input: { touch: [[0.5, 0.6]] } }`. Add points for a swipe. Use `input.fingers` for multiple contacts. Each frame is an array of points indexed by finger, with `null` for a lifted finger. Pointer coordinates are fractions of the canvas from its upper left. HTML5 sends browser events. Desktop input tours are unverified by default. Add `--native-input actions` to `tour --target native` or `verify-build` for script-level checks against the generated bindings. Test OS event delivery and physical devices separately. Native screenshots on macOS require Screen Recording permission.

- Each playable starter includes a `controller` tour. Try `{ input: { gamepad: { left: [.7,0], buttons: ['RPAD_DOWN'], disconnect:true }, seconds:.2 } }`. The HTML5 driver supplies a standard browser controller. In `player` checks, use `yaw_min` or `pitch_max` in degrees to test looking around.
- **Steps:** `walk`, `look`, `use`, `input` (`press`, `hold`, `mouse`, `wheel`, `point`, `click`, `touch`, `fingers`, `gamepad`), `until` (wait for matching Defold state), `settle`, `wait`, `assert`, `screenshot`, `view`, `camera`, `player`, `interact`, `flashlight`, `animation`, `reset`, `reload`, `fps`.
- **Use `walk` + `look` + `use` (or `input`) to prove gameplay**, not `player` (teleport) or `interact` (setup/inspection only).
- **Write paired tours:** intended path, alternative path, failure cases (what must NOT work), recovery, reset, and persistence (`reload`). Break the feature on purpose once to verify the tour actually fails.

## Native iOS

On a Mac with Xcode, use the absolute `java` and `bob.jar` paths from `threefold doctor --json` as `JAVA` and `BOB`. Set `IOS_BUNDLE_ID` to the project's iOS identifier. Run the blocks in the same Bash session from the game root. Keep the iOS settings outside the generated project.

**Choose one destination.** For Simulator on Apple silicon, use these settings.

```bash
target=(--platform arm64_sim-ios --architectures arm64_sim-ios)
EXPECTED=IOSSIMULATOR
```

For a physical iPhone or iPad, **get approval before signing**. Use the matching identity and absolute provisioning profile path for the approved device build.

```bash
target=(--platform arm64-ios --architectures arm64-ios
        --identity "${IDENTITY:?}" --mobileprovisioning "${PROFILE:?}")
EXPECTED=IOS
```

**Export and package.** Keep `--entry game` for the playable entry. For a release, use `--variant release` in both commands.

```bash
set -eu
threefold build --project-only --variant debug --entry game
OUT=$(mktemp -d "$PWD/.build/ios.XXXXXXXX")
printf '[ios]\nbundle_identifier = %s\n' "${IOS_BUNDLE_ID:?}" > "$OUT/ios.settings"
(
  cd .build/project
  "$JAVA" -cp "$BOB" com.dynamo.bob.Bob --variant debug "${target[@]}" \
    --settings "$OUT/ios.settings" --bundle-output "$OUT" resolve build bundle
)
```

**Check the new bundle before installing.** Verify the actual Defold executable and all four nonempty game files even if Bob reported success. Stop on any failed check.

```bash
set -eu
apps=("$OUT"/*.app)
test "${#apps[@]}" -eq 1
APP=${apps[0]}
ID=$(plutil -extract CFBundleIdentifier raw -o - "$APP/Info.plist")
test "$ID" = "$IOS_BUNDLE_ID"
EXE="$APP/$(plutil -extract CFBundleExecutable raw -o - "$APP/Info.plist")"
test -x "$EXE"
xcrun lipo -verify_arch arm64 "$EXE"
xcrun vtool -show-build "$EXE" | grep -E "platform +$EXPECTED$"
strings -a "$EXE" | grep -F 'Defold Engine' >/dev/null
for file in game.projectc game.arci game.arcd game.dmanifest; do
  test -f "$APP/$file"
  test -s "$APP/$file"
done
```

**Install and launch the checked app.** Set `SIM` to the chosen UDID from `xcrun simctl list devices available`.

```bash
xcrun simctl bootstatus "$SIM" -b
xcrun simctl install "$SIM" "$APP"
xcrun simctl launch --terminate-running-process "$SIM" "$ID"
```

For an approved physical device, set `DEVICE` from `xcrun devicectl list devices` and use these commands in place of `simctl`.

```bash
xcrun devicectl device install app --device "$DEVICE" "$APP"
xcrun devicectl device process launch --terminate-existing --device "$DEVICE" "$ID"
```

Confirm the game stays open and presents a playable frame. Inspect the device screen. On Simulator, run `xcrun simctl io "$SIM" screenshot "$OUT/launch.png"` and open the PNG. Report the target, bundle checks and launch result. A PID alone is insufficient.

## Not implemented yet (do not invent or call)

Clearcoat/sheen/transmission maps, round-trip Defold project export to glTF (Studio exports scene art as GLB), WebP/KTX2 or Draco/meshopt glTF, transparent morph or skinned meshes (drawn opaque), lightmap baking, GPU WebGPU probe baking (use `bakeProbes()`), reflection probes, reverb/audio effects, `THREE.Audio` directly (use `sound()`), console bundles (require Defold licensed SDKs), running gameplay scripts in the browser preview, functional contracts beyond `door`/`drawer`/`cabinet`/`item`.
