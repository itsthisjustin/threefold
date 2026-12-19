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
  props: { light: 'lamp_light', intensity: 9 },
}, () => b.box(shade, [0, 0, 0], 0.3, 0.25, 0.3));
export default b.root;
```

Any object with a `script`, `interaction`, `collectible`, `container`, or `inspectable` automatically becomes an independent Defold game object (`motion: 'independent'`).

## Writing a script

For the example above, save this file as `scripts/lamp.ts` relative to the scene file. Add `persistent: true` to the moving object to restore the listed fields on reload.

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

### Lifecycle hooks

| Hook | When it runs |
|---|---|
| `init(self)` | On game start and after `reset`. Do not emit gameplay events here. |
| `onLoad(self)` | After persisted fields in `persist` are restored into `self.state`. |
| `update(self, dt)` | Every frame (`dt` in seconds). |
| `onUse(self)` | When the player interacts with this object; return value becomes the `use` result. |
| `onMessage(self, message, data, from)` | When another script calls `send(id, message, data)`; return value is returned to the caller. |
| `onInput(self, actionId, action)` | Receives Defold input events. |
| `onDefoldMessage(self, messageId, message)` | Receives engine messages (e.g., physics contacts on objects with `relay.script`). |

### `self` fields

- `self.id`, `self.go`, `self.props`
- `self.state`: published state object (tours assert against `objects: { id: { field } }`)
- `self.meta`: target box, parent, anchors, custom metadata
- `self.base_pos`, `self.base_rot`
- `self.moving`, `self.blocked` (`settle` and `use` wait on `moving`)

## Runtime API (`threefold/runtime`)

Typed in `packages/scripts/types/runtime.d.ts`:

- **Events & persistence:** `emit(self, event, data?)`, `save()`
- **Objects & messaging:** `object(id)`, `objects()`, `send(id, message, data?)`, `setEnabled(self, enabled)`, `meshes(self)`
- **Time & physics:** `clock()`, `playerClearance(self, pos, rot)`
- **Lights, uniforms & morphs:** `setLight(id, intensity, color?)`, `getLight(id)`, `setUniform(target, name, value, index?)`, `setMorph(mesh, target, weight)`, `getMorph(mesh, target)`
- **Camera & dynamic spotlight:** `setCamera(camera?)` (`eye`, `target`, `fov`, `ortho`, `near`, `far`, `exposure`, `viewmodel`), `setSpotlight(light?)` (`position`, `direction`, `intensity`, `range`, `angle`, `penumbra`, `color`, `shadow`, `softRadius`, `bounce`). Also available in custom `buildComponents` game scripts without the first-person player library.
- **Animation:** `playAnimation(name, opts?)`, `stopAnimation(name)`, `seekAnimation(name, t, keepPlaying?)`, `animationTime(name)`
- **Sound:** `playSound(id, opts?)`, `stopSound(id)`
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
- `dynamic` — [Runtime mesh buffers and RGBA textures](components.md#editing-mesh-and-texture-resources-at-runtime).
- `inventory` — `inventory.add`, `inventory.remove`, `inventory.count`.
- `lock` — Lock/key checks with `locked` events.
- `moving` — Smooth motion, reversal, and capsule clearance sweep.
- `clearance` — Oriented-box overlap and sampled path clearance checks.
- `grid-ray` — `gridRay` steps across a centred XZ grid by face count, skipping the starting cell and breaking ties X first.
- `grid` — `walkGrid` visits 3D cell intervals up to a distance or time limit, including the starting cell and crossing tied axes together.
- `picking` — `pickingFrame`, `screenRay` and `projectPoint` for perspective and orthographic cameras. See [camera picking and grid traversal](components.md#camera-picking-and-grid-traversal).
- `arc-length` — Constant-speed arc-length parameterization along 3D paths.
- `stick` — Radial dead-zone and diagonal clamping for stick/keyboard input.

### Optional post-processing (`stdlib/postfx/`)
Opt-in perspective screen-space ambient occlusion (`ao`), selective depth-of-field blur (`blur`), bloom (`bloom`), filmic grading (`grade`), sky/weather (`sky`), and bodycam optics/meter (`bodycam`) for Defold render scripts. Only selected passes and samplers are installed. See [`stdlib/postfx/README.md`](../stdlib/postfx/README.md) and [`docs/components.md`](components.md).

## Constraints and error handling

- Scripts may import other local `.ts` files, but **npm packages are not supported** at runtime.
- TypeScript targets **Lua 5.1** for HTML5/Defold compatibility.
- Scripts run **only in Defold** (HTML5 and native desktop), not in the browser preview. Prove script behaviour with `threefold tour`.
- Runtime script errors do not crash the engine silently: they emit a `script_error` event with a Lua traceback, which automatically fails tours.
