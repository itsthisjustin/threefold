# Verification Guide

ThreeFold treats verification as a first-class engineering loop. A scene that compiles is not proven until you have inspected its renders, verified its match against Three.js, and proven its gameplay in the real Defold engine.

## 1. Visual verification (`render` and `compare`)

Render any scene or asset in Defold (HTML5 bundle in headless Chromium):

```bash
threefold render scenes/room.js --views all
```

Always open and visually inspect the PNGs in `artifacts/<id>/defold/`. To compare Defold directly against Three.js on the same views (or on animation poses held by a tour):

```bash
threefold compare scenes/room.js
threefold compare scenes/skinning.js --tour pose --max-changed 0.005
```

The first command writes `artifacts/room/comparison.html`. The pose comparison writes `artifacts/skinning_test/compare-pose/comparison.html` with an interactive before/after slider, pixel-difference map, and statistics.

Use `--max` to limit mean pixel difference and `--max-changed` to limit the fraction of pixels differing by more than 10%. Either limit can fail the command with exit code 1. Choose limits per scene after reviewing the renders.

For an example of a failing check, run `threefold compare scenes/room.js --max 0.05 --max-changed 0.02`. In the Apple Silicon audit, seven of eleven views exceeded the 5% mean limit. The corner view also exceeded the 2% changed-pixel limit. The comparison report is still written on failure.

## 2. Scripted gameplay tours (`tour`)

Tours drive the player in a fresh Defold instance. Use `--target defold` for HTML5 or `--target native` for a desktop bundle. Native tours with `input` steps are unverified by default. Add `--native-input actions` to test script behavior using the compiled action bindings. Review skipped steps and the `unverified` list.

During a tour screenshot, the Defold preview holds ThreeFold’s script updates and animation clock while the browser or native capture tool reads the frame. The step records `frame` and `clock` in `tour.json`. A 30-second timeout releases the hold if the driver disconnects. Browser-only previews and older game bundles still capture live. This hold does not pause the platform audio mixer or the operating system.

To capture a desktop tour, use macOS 14 or newer with the Swift command line tools and grant Screen Recording permission to the process running ThreeFold. The helper captures only the game window. If capture is unavailable, the tour marks screenshots unverified and continues with its other checks.

This example uses the SDK fixture `scenes/room.js`. Add the following entry inside its existing `tours` object, where `enter` opens the door and walks inside.

```js
  collect: [
    ...enter,
    { walk: AT_CABINET },
    { look: { object: 'drawer_2' } },
    { use: true, expect: { object: 'drawer_2', result: 'opening' } },
    { settle: true },
    { look: { object: 'cassette' } },
    { use: true, expect: { result: 'collected' } },
    { assert: { inventory: { cassette_tape: 1 }, objects: { drawer_2: { open: true } } } },
    { screenshot: 'collected' },
  ],
```

### Tour steps

| Step | Purpose |
|---|---|
| `walk: [x, z]` | Moves the player through real physics (`expect: { reached: false }` tests collision). |
| `look: { object }` | Aims the crosshair at a visible face of the object. |
| `use: true` | Interacts with whatever the crosshair ray hits; reports hit details on failure. |
| `input: { press \| hold \| mouse \| wheel \| point \| click \| touch \| fingers \| gamepad }` | Sends browser input to the HTML5 game or [bound actions](#native-action-tests) to the desktop script host. |
| `until: { objects: { door: { open: true } } }, timeout: 4` | Polls for a state match in Defold. Timeout defaults to five game seconds. |
| `settle: true` | Waits for moving parts to finish (fails if blocked unless `expect: { blocked: [...] }`). |
| `wait: seconds` | Waits in game clock seconds. |
| `assert: { ... }` | Checks `inventory`, `objects`, `lights`, `player`, `inputFocus`, `flashlight`, `events`, `no_events`, `counts`, `animations`, `morphs`, `uniforms`, [`instances`](instancing.md#verify-the-output), `sounds`, `audio`. |
| `animation: { clip, time \| loop \| stop }` | Holds, plays, or stops an animation clip. |
| `reload: true` / `reset: true` | A reload relaunches the game with its saves. A reset clears saved progress and restores the world, inventory and player. |
| `screenshot`, `view`, `camera`, `flashlight`, `fps` | Captures images, controls views/flashlight, or locks frame rate. |
| `player`, `interact` | Setup/inspection shortcuts only — do **not** use these to prove gameplay. |

### Checking clip timing

Use the same tour on the original Three.js scene and the compiled Defold game. In this repository, the `timing` tour checks a 15 ms animation, a discrete final key and a clip that only fires events.

```bash
bin/threefold tour scenes/animation.js --tour timing --target browser
bin/threefold tour scenes/animation.js --tour timing --target defold
bin/threefold compare scenes/morph.js --tour poses
```

Set `{ animation: { clip: 'flex', time: 0.5 } }` to hold a pose without firing markers. To test playback in reverse, use `{ animation: { clip: 'deploy', speed: -1 } }`. The browser preview reports clip times, markers and morph weights. Run the game in Defold to check what TypeScript does in response to [animation events](scripting.md#animation-events).

### Checking sound and silence

Test what the script asked for with `sounds`, then test the audio separately. For example, [Pixel Vale](starters.md#pixel-vale) pauses mid-jump, holds attack while paused and checks for silence after queued buffers drain.

```js
{ assert: {
  sounds: { wind: { playing: false, paused: true } },
  events: [{ type: 'sound_paused', sound: 'wind' }],
  audio: { output: [0, 0.0001] },
} }
```

- `sounds` includes `playing`, `paused`, `gain`, `pan` and `speed` per emitter. Actual state changes emit `sound_paused` and `sound_resumed`. Stopping a paused sound clears it.
- `audio.level`, `audio.left` and `audio.right` check the Defold mixer’s RMS reading over 0.1 seconds. On HTML5 that reading can stay at its last value when the engine stops submitting buffers.
- `audio.output` accepts a range. On desktop it checks the master level. On HTML5 the tour measures the largest channel RMS of the Web Audio buffers scheduled or ending within the last 0.25 seconds. Play a sound first. A suspended audio context or a missing buffer stream fails the check. The result records the source and level for each assertion. This checks the game’s output before system volume and speakers.

### Paired runs (proving tests can fail)

For every feature, author paired tours:
1. **Intended path** (happy path)
2. **Alternative path**
3. **Failure cases** (locked door, wrong drawer, closed container, blocked wall)
4. **Recovery** (player blocking a swinging door, stepping back, resuming)
5. **Reset & persistence** (`reset`, `reload`)

Temporarily break the mechanic (e.g. remove `solid` or disable occlusion) and confirm the tour fails before trusting it.

### Testing generated layouts

A tour may be a function of the validated scene parameters. Return steps with the same seed you gave the generator. A step like `{ until: { objects: { deck: { catchable: true } } }, timeout: 2 }` waits for the opening of a catch window. A timeout fails with the unmatched state. Use a separate `assert` to verify the result.

Use `{ input: { click: [0.35, 0.6] } }` for a click and `point` to move without pressing. Use `{ input: { wheel: 'up' } }` or `{ input: { wheel: 'down' } }` to scroll at the current pointer location. The first scroll defaults to the canvas center. A touch gesture is one continuous path, for example `{ input: { touch: [[0.5, 0.7], [0.2, 0.6]] } }`. A single point taps. Coordinates run from 0 to 1 with the canvas origin at the upper left. Defold supplies script coordinates from the lower left.

For movement and other held controls, put `until` inside `input`. The driver releases the keys when the state matches or a timeout interrupts the step. Use either `seconds` or `until` for a hold.

```js
const cross = [
  { input: { hold: ['d', 'w', 'e'], until: { objects: { ranger: { crossed: true } } }, timeout: 6 } },
  { assert: { objects: { ranger: { crossed: true } } } },
];
```

For movement, `player` can match a position without requiring an exact stopping point. Use `near: [x, y, z]` with a distance in meters (`within` defaults to 0.3), or inclusive bounds on `x`, `y` and `z` in meters or `yaw` and `pitch` in degrees. Append `_min` or `_max` to the field name. The same checks work in `until`, `input.until` and `assert`. For example, Bellwether’s `touch` tour stops the stick when the player has backed away from the desk.

```js
const stepBack = {
  input: { touch: [[144/1280, 1 - 114/720]], until: { player: { x_min: -1.918 } }, timeout: 4 },
};
```

### Testing controller input

Each starter has a `controller` tour. For example, Last Stop steers with one stick while aiming with the other. The tour checks which enemy fell, disconnects during a dodge and verifies pause, reconnect, reload and restart.

```bash
threefold tour starter.wave_shooter --tour controller
threefold tour starter.wave_shooter --tour controller --target native --native-input actions
```

Give `gamepad` its own input step. Use Defold button names without the `GAMEPAD_` prefix. Each stick takes `[x, y]` from −1 to 1, with right and up positive. One step presses the buttons and moves the sticks together. The driver returns them to neutral after a tick, a duration in `seconds` or a match for `until`. Set `disconnect: true` to remove the controller while it’s still held. Bind `DISCONNECTED` in the scene to handle that event.

```js
// Turn in the Bellwether depot, then switch on the chest light.
const inspect = [
  { input: { gamepad: { right: [.8, .6] },
    until: { player: { yaw_max: 67, pitch_min: -11 } }, timeout: 3 } },
  { input: { gamepad: { buttons: ['RPAD_RIGHT'] } } },
  { assert: { flashlight: true, player: { yaw_max: 67 } } },
];
```

The HTML5 tour supplies a simulated standard controller through the browser Gamepad API. The actual Defold build reads its mapping and applies its dead zone. The [native action driver](#native-action-tests) sends the bound actions and the supplied axis magnitudes directly. Use a physical device to check its mapping, dead zone and feel. See [reading analog sticks](scripting.md#reading-analog-sticks).

`threefold validate` checks the generated steps before a build. An unknown assertion such as `assert.object` instead of `assert.objects` reports the tour and step. It also catches malformed controller inputs and invalid audio ranges.

### Multi-touch gestures

Use `input.fingers` for a series of contact frames. Each array position identifies one finger. Keep that position across frames, use `null` to lift one finger and keep at least one active until the end. All remaining contacts lift automatically, including on a timeout. Use either `until` or `seconds` to hold the last frame. The same timing options work on a single `touch` path. Avoid combining `hold`, `fingers` or `touch` in one input step.

These steps use the After Hours starter. The first finger pins the tail and the second flicks up. Run `threefold tour starter.skate --tour fingerboard` for the full test.

```js
[
  { input: { fingers: [
    [[0.29, 0.68], [0.69, 0.70]],
    [[0.29, 0.68], [0.52, 0.30]],
  ] } },
  { until: { objects: { deck: { catchable: true } } }, timeout: 2 },
  { input: { touch: [[0.5, 0.5]] } },
  { until: { objects: { deck: { bonus: true } } }, timeout: 2 },
]
```

Use `threefold tour starter.sidescroller --tour touch` to exercise two held buttons and `threefold tour starter.wave_shooter --tour touch` to steer and fire at the same time.

### Testing a phone viewport

Run the HTML5 game in a browser window sized in CSS pixels. The default is 1280 × 720. A custom size gets a separate tour directory, so a portrait check leaves the landscape screenshots intact. Scenes using the default `fit` setting keep their aspect ratio. See [responsive layouts](components.md#responsive-layouts) for a game that adapts to the window.

```bash
threefold tour starter.skate --tour fingerboard --viewport 390x844
threefold record starter.skate --drive fingerboard --fixed 30 --viewport 390x844 --output flip.json
threefold replay flip.json --repeat 2
```

Replay reads the recorded viewport. A manual recording takes the size of the window where you play. `--viewport` is for HTML5 tours and `record --drive` only. It sets the window size and leaves the browser’s device scale factor unchanged. Use `npm run arcade:check` after `npm run arcade:build` to test a change of orientation in a touch-enabled browser. Test real devices separately.

### Testing a shared arcade

Run these commands from the SDK checkout that built the games. Point both at the extracted folder containing `games.json`.

```bash
npm run arcade:check -- /path/to/arcade
npm run arcade:tours -- /path/to/arcade
```

Omit the path to test `artifacts/arcade/` after `npm run arcade:build`. Neither check recompiles the games. The first opens the menu in Chromium, plays with keyboard and touch input, switches focus mid-action, rotates the viewport and returns to saved games. The second runs the checkout’s default starter tours directly against the delivered HTML5 files. Each tour starts with fresh browser storage and uses a 20 Hz simulation step. After Hours runs at 390 × 844. The other games run at 1280 × 720.

Look beside the game folder for `arcade-check/`. It contains the menu and game screenshots, a summary in `tours/results.json` and per-tour steps, assertions and captures under `tours/<game>/<tour>/`. A failed or unverified tour makes the command fail.

### Native action tests

```bash
threefold tour starter.railway --tour delivery --target native --native-input actions
threefold verify-build starter.skate --tour persistence --native-input actions
```

The desktop driver reads the generated bindings and sends the corresponding actions to the script host on simulation ticks. This covers script input, held actions, directional stick values, controller disconnects, pointer motion and single- or multi-finger gestures. It leaves OS event delivery and physical device mappings unverified. The HTML5 tour uses browser events. Test hardware-specific controls and simultaneous fingers on the target device. The desktop action driver is separate from frame-locked HTML5 replay.

## 3. Art substitution (`compare --behavior`)

When using `functional.*` contracts, verify that swapping graybox stand-ins for final art produces identical gameplay outcomes, inventory, object states, positions, and event sequences:

```bash
threefold compare scenes/room.js --behavior
```

## 4. Frame-locked record & replay

Scenes with custom controllers work without the built-in first-person player. Record real human play (press `F9` to save) or an input-only tour at a fixed frame rate, then replay it deterministically through the game's own input listeners:

```bash
threefold record starter.skate --drive ollie --fixed 30 --output recordings/session.json
threefold replay recordings/session.json --repeat 3
```

Recording includes keyboard, pointer, wheel and touch events. For a standard browser controller in slot zero, the recorder saves changes to four axes and 17 digital buttons, plus connection and disconnection. Device identifiers are omitted. Try `threefold record starter.sidescroller --drive controller --fixed 30 --output recordings/pad.json`.

Run both commands from the project root. Recordings default to the project's `recordings/` folder. You can move the project with its recordings. ThreeFold fingerprints the files and their relative names, so moving the SDK or the game preserves the fingerprint. A changed file produces a notice when you replay.

`replay` checks input delivery, the frame count, gameplay events, the state sampled every 30 frames and the final state. It reports the first differing state sample and frame times (`median`, `p95`, `p99`, `max`). New recordings also compare sound commands on their exact simulation frames. Older recordings still check playback starts. Mixer callbacks such as `sound_finished` follow elapsed time and can move between frames. If their sequence or timing changes, `runs[].audio` in `replay.json` includes both event lists. Use a tour's audio assertions to check the actual output.

## 5. Clean-room builds, evidence, and checkpoints

- **`threefold verify-build <scene>`** — Copies the HTML5 and native bundles outside the workspace, checks SHA-256 manifests, scans for leaked workspace paths, and runs HTML5 tours and recordings with external network access blocked. Native runs do not block network access. Pass `--native-input actions` to exercise input tours on the desktop script host. Check the unverified list for skipped coverage. Audio and persistence checks count only when selected tours run the corresponding assertions successfully. Follow a reload with an assertion about the restored data.
- **`threefold verify-resources [scene]` & `verify-geometry <scene>`** check SHA-256 manifests, triangle equivalence, shared Model geometry and the transforms and tints of each copy.
- **`threefold evidence <scene>`** — Writes a unified `artifacts/<id>/evidence.json` aggregating structural, visual, behavioural, replay, and clean-launch proof. Rerun tours, `compare --behavior`, and `verify-build` after edits. Check the missing and stale entries even when the command succeeds.
- **`threefold checkpoint save <scene>`** — Snapshots the last two verified builds (exact source, patch, recordings, tours, evidence, screenshots) into `.threefold/checkpoints/` and writes `.threefold/NEXT.md` for seamless handoff to the next session.
