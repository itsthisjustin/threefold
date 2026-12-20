# Gameplay Scripting Guide

In ThreeFold, gameplay behaviour is written in **TypeScript** and compiled to **Lua 5.1** via TypeScriptToLua during `validate` and `compile`. Scripts are type-checked against both the **full Defold API** (`@ts-defold/types`) and the ThreeFold runtime API (`threefold/runtime`).

## Attaching a script to an object

Reference a script relative to the scene file, or reference a built-in standard script with `threefold:<name>`:

```js
import * as THREE from 'three';
import { builder } from 'threefold/authoring';

const b = builder();
const shade = new THREE.MeshStandardMaterial({ color: 0xf4e8c1 });
b.light([0, 1.8, 0], 0xffdfa8, 9, 6, { id: 'lamp_light', dynamic: true });
b.moving('lamp', [0, 1.4, 0], {
  script: './scripts/lamp.ts',
  persistent: true,
  props: { light: 'lamp_light', intensity: 9 },
}, () => b.box(shade, [0, 0, 0], 0.3, 0.25, 0.3));
export default b.root;
```

Any object with a `script`, `interaction`, `collectible`, `container`, or `inspectable` automatically becomes an independent Defold game object (`motion: 'independent'`). This includes the object you return from the scene function. Give it a stable `id`.

## Writing a script

Use the default export for the behavior object. A default function or class cannot be used as a scene script. If a hook goes unused, check the [callback names for your host](components.md#callback-names). For example, `on_input` belongs to a custom Defold component. A scene object receives input through `onInput`.

For the example above, save this file as `scripts/lamp.ts` relative to the scene file. The lamp saves its switch state and reapplies the light level when the scene reloads.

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

### Saving progress

Mark the object `persistent: true` and list the fields you want in `persist`. Call `save()` at a checkpoint. It writes the listed state of **all** persistent objects in the scene. Use plain values, arrays and tables. Save the data needed to rebuild a mesh or position a camera. Keep resource handles and ongoing gestures out of the save file.

At launch, ThreeFold runs every `init`, restores the fields of all saved objects, then calls `onLoad` on each restored object. Apply the restored state to the scene there. Calling `save()` from `init` can overwrite a previous run before it loads.

The save file defaults to the scene ID. Give different scenes or games with the same ID distinct keys. A scene can export a string or a function of the resolved parameters. For example, Orchard Line stores a different file for each terrain seed.

```js
export const saveKey = ({ seed }) => 'orchard_v1_' + seed;
```

Use 1 to 96 ASCII letters, digits, underscores or hyphens. Run `threefold inspect starter.railway --set seed=12` to see the resolved key. The `persistence` tour digs a column, reloads, earns a delivery and a star, reloads again, then checks that restarting clears progress. A tour runs with isolated storage. Its `{ reload: true }` steps keep that storage.

### Lifecycle hooks

| Hook | When it runs |
|---|---|
| `init(self)` | On game start and after `reset`. Do not emit gameplay events here. |
| `onLoad(self)` | After persisted fields in `persist` are restored into `self.state`. |
| `update(self, dt)` | Every frame (`dt` in seconds). |
| `onAnimation(self, event)` | Receives [animation events](#animation-events) after poses are applied and before the script update. |
| `onUse(self)` | When the player interacts with this object; return value becomes the `use` result. |
| `onMessage(self, message, data, from)` | When another script calls `send(id, message, data)`; return value is returned to the caller. |
| `onInput(self, actionId, action)` | Receives Defold input events. |
| `onInputFocus(self, active)` | Called when another script takes or releases exclusive input and this script gains or loses input. Clear held controls on loss. |
| `onWindow(self, event, data)` | Receives [window events](#window-events) such as focus loss and resize, even during another object's input capture. |
| `onDefoldMessage(self, messageId, message)` | Receives engine messages (e.g., physics contacts on objects with `relay.script`). |

### `self` fields

- `self.id`, `self.go`, `self.props`
- `self.state`: published state object (tours assert against `objects: { id: { field } }`)
- `self.meta`: target box, parent, anchors, custom metadata
- `self.base_pos`, `self.base_rot`
- `self.moving`, `self.blocked` (`settle` and `use` wait on `moving`)

## Scene input bindings

Export a map from the scene to name the actions sent to `onInput`. Use Defold input names without their `KEY_`, `MOUSE_BUTTON_` or `GAMEPAD_` prefixes.

```js
export const bindings = {
  keys: { SPACE: 'jump', W: 'jump', F: 'restart' },
  mouse: { LEFT: 'jump', WHEEL_UP: 'zoomIn', WHEEL_DOWN: 'zoomOut' },
  gamepad: { RPAD_DOWN: 'jump' },
  touch: 'fingers',
};
```

This map replaces the built-in first-person bindings. Include every action the scripts use. A project's explicit `bindings` setting takes precedence. Check `action.pressed` or `action.released` for transitions. Single-finger taps and swipes can use the left mouse action. For a separate multi-touch stream choose a distinct action name with `touch` and read `action.touch`. Avoid counting both events as separate actions for one finger.

`validate` checks the binding names against the inputs in the pinned Defold version. Use `WHEEL_UP` and `WHEEL_DOWN` in `mouse` for the wheel. Bellwether moves by one station on a pressed action while the radio owns input. To exercise this path in a tour, use `{ input: { wheel: 'up' } }` or `{ input: { wheel: 'down' } }`.

### Reading analog sticks

Defold sends the positive and negative halves of each axis as separate actions. For a top-down actor, add these entries to the scene’s `bindings.gamepad` map.

```js
export const bindings = {
  gamepad: {
    LSTICK_LEFT: 'west', LSTICK_RIGHT: 'east',
    LSTICK_DOWN: 'south', LSTICK_UP: 'north',
    DISCONNECTED: 'unplug',
  },
};
```

Read each stick once per update. A missing sample returns to zero, including when a controller disappears without sending a release. This script moves an independent object along the ground.

```ts
import { defineScript } from 'threefold/runtime';
import { stickInput } from 'threefold/stdlib/stick';

const move = stickInput(hash('west'), hash('east'), hash('south'), hash('north'));
export default defineScript({
  onInput(self, key, action) {
    if (key === hash('unplug')) move.clear();
    else move.push(key, action.value);
  },
  update(self, dt) {
    const { x, y } = move.read();
    const p = go.get_position(self.go);
    p.x += 3 * x * dt;
    p.z -= 3 * y * dt;
    go.set_position(p, self.go);
  },
});
```

`push` returns true when the action belongs to this stick. `read(deadZone, exponent)` applies a radial dead zone (default 0.08), limits the vector to unit length and clears the samples. The default exponent is 1. Use an exponent above 1 for finer aiming near the center. Omit the last two arguments to `stickInput` for horizontal movement only. See the [controller tests](verification.md#testing-controller-input).

### Switching control prompts

Use `inputMethod()` from `threefold/stdlib/input` to switch hints when players change devices. Feed it each action for one player, including the bound multi-touch action. Read it once per update. For a panel with three [painted rows](generators.md#paint-control-prompts), attach this script to the panel and bind `DISCONNECTED` to `unplug` in the scene.

```ts
import { defineScript, meshes } from 'threefold/runtime';
import { inputMethod, InputMethod } from 'threefold/stdlib/input';
import { setFrame } from 'threefold/stdlib/atlas';

const method = inputMethod();
export default defineScript<{}, { shown?: InputMethod }>({
  init() { method.reset(); },
  onInput(self, key, action) {
    if (key === hash('unplug')) method.reset();
    else method.push(action);
  },
  update(self) {
    const next = method.read();
    if (self.state.shown === next) return;
    self.state.shown = next;
    const row = next === 'keys' ? 0 : next === 'touch' ? 1 : 2;
    setFrame(meshes(self)[0].url, 1, 3, row, 0);
  },
});
```

`read()` returns `keys` for a key or mouse press, `touch` for contacts and `controller` for a button press or axis value beyond the dead zone (default 0.16). Touch takes priority over a mirrored click in the same frame. Before the first action and after `reset()`, native iOS and Android start with touch prompts. HTML5 checks the primary pointer once. A phone shows touch controls right away, while a touchscreen laptop with a mouse as its primary pointer starts with keyboard prompts. Other platforms default to `keys`. Pass a fallback to override that choice until the first action. After Hours uses `read('touch')` in portrait.

Bind the controller's `DISCONNECTED` event to a distinct action. The scene runtime delivers that action and drops any remaining input from that controller slot in the same update. Clear held controls in the handler. A button release may never arrive. If a panel [captures input](#exclusive-input), send its actions to the same helper as the player, as in Bellwether.

### Mouse and touch together

Defold can send a mouse action for the first finger. Its mouse stream can also miss a quick tap when the press and release both arrive within a frame. Bind `mouse: { LEFT: 'tap' }` and `touch: 'fingers'`, then feed both actions to `pointerInput()`. It prefers the touch list when both arrive. Give each controller its own instance and read it once per update.

```ts
import { defineScript } from 'threefold/runtime';
import { pointerInput } from 'threefold/stdlib/pointer';

const pointer = pointerInput();
export default defineScript<{}, { presses: number }>({
  init(self) { self.state.presses = 0; pointer.clear(); },
  onInput(_self, key, action) {
    if (key === hash('tap') || key === hash('fingers')) pointer.push(action);
  },
  onInputFocus(_self, active) { if (!active) pointer.clear(); },
  update(self) {
    const frame = pointer.read();
    if (!frame) return;
    for (const p of frame.contacts) if (p.pressed) self.state.presses++;
  },
});
```

Each frame gives `touch` and `contacts`. A contact has `id`, `x`, `y`, `dx`, `dy`, `pressed` and `released`. Track a finger by ID across frames. Array order may change. Coordinates use logical game units from the lower left. Keep active gestures in your own state and cancel them on focus loss or reset. See [After Hours](starters.md#after-hours) for a two-finger flick and [multi-touch tours](verification.md#multi-touch-gestures) for tests.

### Capturing the mouse

For first-person play, give one component ownership of `mouseCapture()` from `threefold/stdlib/pointer`. Keep the [mouse and touch actions](#mouse-and-touch-together) together until the next update so a touch cannot trigger a mouse lock.

```ts
import { InputAction } from 'threefold/runtime';
import { inputMethod } from 'threefold/stdlib/input';
import { mouseCapture, pointerInput } from 'threefold/stdlib/pointer';

export default function lookInput() {
  const capture = mouseCapture();
  const method = inputMethod();
  const pointer = pointerInput();
  let motion: InputAction | undefined;
  return {
    push(key: hash | undefined, action: InputAction) {
      method.push(action);
      if (key === undefined) motion = action;
      if (key === hash('tap') || key === hash('fingers')) pointer.push(action);
    },
    update(inField: boolean) {
      const frame = pointer.read();
      const delta = motion;
      motion = undefined;
      capture.set(inField && method.read() === 'keys');
      if (frame?.touch || !(delta || frame)) return;
      const pressed = frame?.contacts[0]?.pressed;
      if (capture.accept(pressed)) {
        return { dx: delta?.dx ?? 0, dy: delta?.dy ?? 0, use: !!pressed };
      }
    },
    clear() {
      motion = undefined;
      pointer.clear();
      capture.set(false);
    },
  };
}
```

Create one instance and call `push` from your input handler. Pass `true` to `update` only while playing with input focus. Apply the returned delta and use action to the player when present. Call `clear` on focus loss and shutdown. On desktop Defold changes the lock when the requested state changes. HTML5 waits for a fresh mouse press on the game canvas. The first click captures the pointer, the next interacts. Escape or a denied request leaves the pointer free until another click. An unsupported browser still accepts ordinary mouse input. Native phone builds skip mouse locking.

### Extending the first-person controller

The default export of `threefold/stdlib/player` is the standard TypeScript script. Spread it into a custom player to keep its capsule collision, inventory, desktop controls and tour messages. Forward hooks you override to the standard controller. The controller holds state for one player.

- `moveLocal(right, forward)` sets the axes for the next update. Call it every frame while steering. The controller limits diagonal movement to the normal walking speed.
- `turn(yaw, pitch)` adds angles in radians and limits the pitch. Spawn angles are in degrees.
- `use(self, direction?)` casts from the eye up to `props.reach` meters (default 2). Omit the direction to use the center of the view. Pass a nonzero world-space vector to use a point elsewhere on the screen.

For a tap away from the crosshair, use the camera's vertical field of view and aspect ratio to compute a ray. This helper expects normalized coordinates measured from the bottom left.

```ts
import { Obj, player } from 'threefold/runtime';
import { PlayerProps, PlayerState, use } from 'threefold/stdlib/player';
import { pickingFrame, screenRay } from 'threefold/stdlib/picking';

export function tap(self: Obj<PlayerProps, PlayerState>, u: number, v: number,
                    fovDegrees: number, aspect: number) {
  const pose = player()!;
  const frame = pickingFrame({
    eye: pose.eye, target: pose.eye.add(pose.direction), fov: math.rad(fovDegrees),
  }, aspect);
  const d = screenRay(frame, u, v).direction;
  return use(self, vmath.vector3(d.x, d.y, d.z));
}
```

In the Bellwether starter, `scripts/depot.ts` handles taps and drags before calling `controller.update!(self, dt)`. The drawer carries `container` metadata. A collectible with `reachInside` stays out of reach while an enclosing container is moving or its `state.open` is `false`. A static container with no open state stays accessible.

### Exclusive input

An enabled object with an `onInput` hook can call `captureInput(self)` to receive the scene’s input exclusively. Call `captureInput()` to return to normal delivery. Disabling the owner or resetting the scene releases capture. `inputFocus()` returns the current owner or `undefined`. Change capture outside `onInputFocus`.

Bellwether uses this for the terminal and radio. While inspecting an object, A/D can tune the receiver without moving the player. On exit, the inspection camera blends back toward `player()?.eye` and `player()?.direction` before it releases control. A tour can check `{ assert: { inputFocus: 'radio' } }` and then `{ assert: { inputFocus: false } }`.

### Window events

Use `onWindow` for changes to the game window. The scene host registers one [Defold window listener](https://defold.com/ref/window-lua/#window.set_listener) when a script implements this hook. It forwards the event to every enabled script with the hook, including during exclusive input. Registering a second listener with `window.set_listener` would replace the first one.

```ts
import { defineScript, pauseSound } from 'threefold/runtime';

// Attach to a scene with a looping sound called wind and a pause binding.
export default defineScript<{}, { paused: boolean }>({
  init(self) { self.state.paused = false; },
  onWindow(self, event) {
    if (event === window.WINDOW_EVENT_FOCUS_LOST || event === window.WINDOW_EVENT_ICONIFIED) {
      self.state.paused = true;
      pauseSound('wind');
    }
  },
  onInput(self, key, action) {
    if (key === hash('pause') && action.pressed) {
      self.state.paused = !self.state.paused;
      pauseSound('wind', self.state.paused);
    }
  },
  update(self, dt) {
    if (self.state.paused) return;
    // Advance this object's simulation here.
  },
});
```

`window.WINDOW_EVENT_RESIZED` provides `data.width` and `data.height`. After Hours waits for the next update to read `window.get_size()` and reposition the score and touch controls. The skate and combat games clear held actions on focus loss, pause the round and wait for an explicit resume. Each game controls its own simulation. Other scripts, clips and the engine clock can keep running.

### Animation events

Use a marker to trigger a gameplay change at a pose. For example, Orchard Line awards a delivery when the fruit reaches the bin. The greenhouse switches back to a swaying plant when its growth clip finishes.

Attach markers in seconds to a Three.js clip with `clip.userData.threefold = { events: [{ time: 1.2, name: 'bloom' }] }`. The marker must fall within the clip. Include the clip in `root.animations` or the scene’s `animations` export. You can also pass `events` to `rig.bake`.

```ts
import { defineScript, playAnimation } from 'threefold/runtime';

export default defineScript<{}, { blooms: number }>({
  init(self) { self.state.blooms = 0; },
  onAnimation(self, event) {
    if (event.clip !== 'specimen_grow') return;
    if (event.type === 'animation_finished') {
      playAnimation('specimen_sway', { loop: true });
    } else if (event.event === 'bloom') {
      self.state.blooms++;
    }
  },
});
```

Every enabled scene script with this hook receives the scene’s clip events. Filter by `event.clip`. The `AnimationEvent` type includes `time` in clip seconds and `reversed` for the playback direction. Narrow by `type` to read the marker name in `event.event`.

- `animation_event` fires for crossed markers in playback order, including markers at the starting pose and on each loop. A slow frame can cross several markers.
- `animation_finished` fires at the end of a non-looping clip, or at time zero when playing backwards. Seeking and stopping do not emit events.
- You can start another clip in the handler. Its starting markers wait for the next dispatch. To test the handoff, run `threefold tour starter.railway --tour unload` and `threefold tour starter.railway --tour delivery`.

### Sprite atlases

Use `atlasFrame(columns, rows, index)` in authoring code to get `{ scaleX, scaleY, u, v }` for the primary UVs. Indices count from zero across the top row. In gameplay, `setFrame` writes the mesh component’s `uv_transform` constant. Cache the component URL from `meshes(self)` when updating poses frequently.

Set up this hound in the scene using the [character generator](generators.md#draw-and-animate-a-character).

```js
import { builder } from 'threefold/authoring';
import { actorPanel, spriteMaterial, poses, clips, sheet } from 'threefold/generators/sprites';

export default function scene() {
  const b = builder();
  const material = spriteMaterial();
  const { columns, rows, cell } = sheet;
  const props = { columns, rows, cell, start: poses.hound, gallop: clips.gallop };
  b.moving('hound', [0, 0.5, 0], { script: './scripts/hound.ts', props }, () =>
    actorPanel(b, material, 0.02, poses.hound));
  return b.root;
}
```

In `scripts/hound.ts`, sample the gallop twice a second. The phase is measured in cycles. `clipFrame(range, phase, true)` wraps in either direction. Omit `true` for a one-shot clip that holds its last pose.

```ts
import { defineScript, meshes } from 'threefold/runtime';
import { clipFrame, setFrame, type AtlasCell, type FrameRange } from 'threefold/stdlib/atlas';

type Props = {
  columns: number; rows: number; cell: AtlasCell; start: number; gallop: FrameRange;
};
export default defineScript<Props, { time: number }>({
  init(self) { self.state.time = 0; },
  update(self, dt) {
    self.state.time += dt;
    const p = self.props;
    const tile = clipFrame(p.gallop, self.state.time * 2, true);
    setFrame(meshes(self)[0].url, p.columns, p.rows, tile, p.start, p.cell);
  },
});
```

The fifth argument to `setFrame` is the original frame baked into this panel. Use `undefined` for geometry that covers the whole texture. The optional sixth argument is the normalized size of a cell in a sheet padded on the right and bottom. For a sheet that fills the texture, omit it. The same two optional arguments follow `index` in `atlasFrame`.

Give independently animated panels their own motion groups. Custom shaders need their own UV logic.

## Runtime API (`threefold/runtime`)

For [runtime objects](spawning.md) use `spawnObject`, `cloneObject`,
`reparentObject` and `destroyObject` in scene scripts. A copy runs `init`
with fresh state and `onDestroy` on removal or reset. For visual copies
use [instance pools](instancing.md#reuse-pool-slots) with `acquireInstance`,
`updateInstance` and `releaseInstance`.

Typed in `packages/scripts/types/runtime.d.ts`:

- **Events & persistence:** `emit(self, event, data?)`, `save()`
- **Objects & messaging:** `object(id)`, `objects()`, `send(id, message, data?)`, `setEnabled(self, enabled)`, `meshes(self)`
- [**Model instances**](instancing.md#edit-individual-copies) use zero-based indices. Read with `getInstanceCount(id)` and `getInstance(id, index)`. For `instances: 'dynamic'` use `setInstanceTransform(id, index, pose)`, `setInstanceColor(id, index, rgb)` and `setInstanceVisible(id, index, visible)`.
- **Time & physics:** `clock()`, `playerClearance(self, pos, rot)`
- **Lights, uniforms & morphs:** `setLight(id, intensity, color?)`, `getLight(id)`, `setUniform(target, name, value, index?)`, `setMorph(mesh, target, weight)`, `getMorph(mesh, target)`
- **Camera & dynamic spotlight:** `setCamera(camera?)` (`eye`, `target`, `fov`, `ortho`, `near`, `far`, `exposure`, `viewmodel`), `setSpotlight(light?)` (`position`, `direction`, `intensity`, `range`, `angle`, `penumbra`, `color`, `shadow`, `softRadius`, `bounce`). Also available in custom `buildComponents` game scripts without the first-person player library.
- **Animation:** `playAnimation(name, opts?)`, `stopAnimation(name)`, `seekAnimation(name, t, keepPlaying?)`, `animationTime(name)`
- **Sound:** `playSound(id, { volume, speed })`, `setSoundVolume(id, gain)`, `pauseSound(id, paused = true)`, `stopSound(id)`. Gain is 0–1. Playback speed defaults to 1. Pass `false` to resume the existing voice. Starting another play on the same emitter restarts it. Pausing or resuming an idle emitter has no effect. Tours can check [sound events and output](verification.md#checking-sound-and-silence).
- **Player & picking:** `player()`, `pick(from, to)`, `rayHits(from, to)`, `useObject(id)`, `aimPoint(id, eye)`, `publishPlayer(pose)`, `setFlashlight(on)`, `flashlight()`

Vector math uses Defold's `vmath` methods (`a.add(b)`, `a.sub(b)`, `v.mul(2)`, `q.mul(r)`), which compile directly to Lua operators.

## Standard library (`stdlib/`)

### Standard scripts (`script: 'threefold:<name>'`)
- `player` — First-person kinematic capsule controller (WASD, mouse look, E/click to use, F flashlight, Shift run).
- `hinge` — Swinging doors/lids with player-clearance blocking and `latched` events.
- `slider` — Sliding drawers/panels with player-clearance blocking.
- `collectible` — Inventory pickup (respects container occlusion).
- `switch`, `button`, `inspectable` — Toggle, momentary trigger, and inspection text.

### Reusable TypeScript modules (`import ... from 'threefold/stdlib/<name>'`)
- `atlas` — `clipFrame` samples a clip. `atlasFrame` computes a tile transform and `setFrame` applies it at runtime.
- `dynamic` — [Runtime mesh buffers and RGBA textures](components.md#editing-mesh-and-texture-resources-at-runtime).
- `inventory` — `inventory.add`, `inventory.remove`, `inventory.count`.
- `lock` — Lock/key checks with `locked` events.
- `moving` — Smooth motion, reversal, and capsule clearance sweep.
- `clearance` — For an oriented XZ box with `x`, `z`, `halfX`, `halfZ`, `cos` and `sin`, `segmentBox` returns a segment entry fraction, `separateCircle` a push-out vector and `boxDetour` the next waypoint around one prop. A clear path returns `undefined`. Re-evaluate while moving. For a maze use a path planner.
- `heightfield` — `heightfieldVertices` counts or writes exposed faces of a rectangular grid of stacked cells. See [runtime terrain](components.md#editing-mesh-and-texture-resources-at-runtime).
- `grid-ray` — `gridRay` steps across a centred XZ grid by face count, skipping the starting cell and breaking ties X first.
- `grid` — `walkGrid` visits 3D cell intervals up to a distance or time limit, including the starting cell and crossing tied axes together.
- `picking` — `pickingFrame`, `screenRay`, `screenPoint` and `projectPoint` for perspective and orthographic cameras. See [camera picking and grid traversal](components.md#camera-picking-and-grid-traversal).
- `arc-length` — `arcLength` maps distances to curve parameters. `polyline(points)` returns `length`, cumulative `distances` and `sample(metres)` for at least two points with distinct adjacent positions. Each sample gives `x, y, z` and a unit direction `dx, dy, dz`. Distances clamp to the endpoints.
- `input` — [inputMethod](#switching-control-prompts) tracks the last control scheme used by one player.
- `pointer` — [pointerInput](#mouse-and-touch-together) combines a bound mouse button and the touch stream once per update. [mouseCapture](#capturing-the-mouse) manages mouse look on desktop and HTML5.
- `stick` — [stickInput](#reading-analog-sticks) collects directional actions. `radialGain` applies a dead zone and limits diagonal movement.

### Optional post-processing (`stdlib/postfx/`)
Opt-in perspective screen-space ambient occlusion (`ao`), selective depth-of-field blur (`blur`), bloom (`bloom`), filmic grading (`grade`), sky/weather (`sky`), and bodycam optics/meter (`bodycam`) for Defold render scripts. Only selected passes and samplers are installed. See [`stdlib/postfx/README.md`](../stdlib/postfx/README.md) and [`docs/components.md`](components.md).

## Conditions and defaults

ThreeFold applies JavaScript truth tests to the gameplay you write in TypeScript. For example, if a player muted the music by setting volume to `0`, `volume ?? 1` keeps it muted. Using `volume || 1` would turn the music back on.

| Value of `x` | `Boolean(x)` | `x \|\| 5` | `x ?? 5` |
| --- | --- | --- | --- |
| `0` | `false` | `5` | `0` |
| `""` | `false` | `5` | `""` |
| `false` | `false` | `5` | `false` |
| `undefined` or `null` | `false` | `5` | `5` |
| `NaN` | `false` | `5` | `NaN` |
| `"0"` | `true` | `"0"` | `"0"` |

The same rules apply to `if`, loop conditions, `!`, the conditional operator and short-circuit expressions. The right side of `&&` and `||` runs only when needed. Logical assignments such as `hints[index++] ||= nextHint()` evaluate the index once.

Both scene scripts and project components use this translation. The primitive `Boolean(value)` and the callback `.filter(Boolean)` are supported. Keep arrays dense. Lua can lose the length of an array with missing entries. For a literal filtered immediately, such as `[first, optional, last].filter(Boolean)`, ThreeFold protects the remaining items even if `optional` is undefined.

## Constraints and error handling

- Scripts may import other local `.ts` files, but **npm packages are not supported** at runtime.
- TypeScript targets **Lua 5.1** for HTML5/Defold compatibility.
- Scripts run **only in Defold** (HTML5 and native desktop), not in the browser preview. Prove script behaviour with `threefold tour`.
- The host logs hook exceptions and emits a `script_error` event with a traceback. A tour fails even when a later reset clears the event log.
